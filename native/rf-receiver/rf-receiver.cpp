// rf-receiver: a console helper that reads clicker receivers through the vendor
// SDK (librf21x v399, vendor/) and talks to the offline runner over stdin/stdout.
//
// The runner starts it hidden (no window). One command per line on stdin, one
// event per line on stdout, both JSON. Every command may carry "seq", which the
// "reply" event echoes back.
//
// Commands:
//   {"cmd":"list"}                                    -> reply with "devices":[...]
//   {"cmd":"open","rid":"r1","path":"..","type":3,"min":1,"max":200,"skip305":0}
//   {"cmd":"close","rid":"r1"}
//   {"cmd":"start","rid":"r1","quiz":2,"p1":10,"p2":-1,"newQuiz":1}
//   {"cmd":"stop","rid":"r1"}
//   {"cmd":"setId","rid":"r1","keypad":12}
//   {"cmd":"direct","rid":"r1","quiz":10,"code":[3,1]}
//   {"cmd":"readSn","rid":"r1","isDefault":0}  (or "path"+"type" for a receiver that is not open)
//   {"cmd":"writeSn","rid":"r1","sn":"01234567"}
//   {"cmd":"resetSn","rid":"r1"}
//   {"cmd":"quit"}
// Events:
//   {"ev":"ready","version":".."}
//   {"ev":"reply","seq":N,"cmd":"..","ok":true|false,...}
//   {"ev":"msg","rid":"r1","t":ms,"mtype":2,"keypad":12,"data":"A","quizType":2,"quizNumber":0,"stamp":0,"raw":"5A 00 .."}
//   {"ev":"gone","rid":"r1"}   the receiver's USB device disappeared; it is closed.
//   {"ev":"rx","rid":"r1","t":ms,"why":"unknown|skipped|overflow","raw":"27 A5 .."}
//       bytes the receiver sent that the vendor SDK did not turn into a message
//       (219/317 only), so a reply it does not recognise is still visible.
//
// Receivers are opened by their USB device path ("hid://path:<path>"), not by
// their serial number, so two receivers that share a serial number (which is
// how keypads are paired to them) are still two receivers.

#include "rf21x-api.h"
#include "hidapi.h"

// Patches in vendor/rf21x-c/rf21x-api.cpp.
int rf21x_takeDropped(rf21x_Device device, char *out, int size);
void rf21x_setSkip305v(int on);

#include <windows.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include <chrono>
#include <iostream>
#include <map>
#include <mutex>
#include <string>
#include <thread>
#include <vector>
#include <atomic>

static const char *VERSION = "1.0.0 (librf21x v399)";
static const unsigned short RECEIVER_VID = 0x10C4;
static const unsigned short RECEIVER_PID = 0x1819;
static const wchar_t *RECEIVER_PRODUCT = L"HID Audience Response System";

static std::mutex g_out;
static std::chrono::steady_clock::time_point g_start = std::chrono::steady_clock::now();

static long long nowMs()
{
    return std::chrono::duration_cast<std::chrono::milliseconds>(
               std::chrono::steady_clock::now() - g_start).count();
}

static void emit(const std::string &line)
{
    std::lock_guard<std::mutex> lock(g_out);
    fwrite(line.data(), 1, line.size(), stdout);
    fputc('\n', stdout);
    fflush(stdout);
}

// ---------------------------------------------------------------- JSON out

static std::string jsonStr(const std::string &s)
{
    std::string o = "\"";
    for (unsigned char c : s)
    {
        switch (c)
        {
        case '"': o += "\\\""; break;
        case '\\': o += "\\\\"; break;
        case '\n': o += "\\n"; break;
        case '\r': o += "\\r"; break;
        case '\t': o += "\\t"; break;
        default:
            if (c < 0x20 || c >= 0x7F)
            {
                char b[8];
                snprintf(b, sizeof(b), "\\u%04x", c);
                o += b;
            }
            else
            {
                o += (char)c;
            }
        }
    }
    return o + "\"";
}

static std::string wideToUtf8(const wchar_t *w)
{
    if (!w) return "";
    int n = WideCharToMultiByte(CP_UTF8, 0, w, -1, NULL, 0, NULL, NULL);
    if (n <= 1) return "";
    std::string s(n - 1, '\0');
    WideCharToMultiByte(CP_UTF8, 0, w, -1, &s[0], n, NULL, NULL);
    return s;
}

// JSON strings carry non-ASCII as \u escapes above, which is fine for paths
// (ASCII on Windows) and for product strings we only display.

// ---------------------------------------------------------------- JSON in
// A tiny reader for the flat objects the runner sends: string, number and
// array-of-number values. Anything else is ignored.

struct Cmd
{
    std::map<std::string, std::string> str;
    std::map<std::string, long long> num;
    std::map<std::string, std::vector<int>> arr;
    bool has(const std::string &k) const { return str.count(k) || num.count(k) || arr.count(k); }
    long long n(const std::string &k, long long d) const
    {
        auto it = num.find(k);
        return it == num.end() ? d : it->second;
    }
    std::string s(const std::string &k) const
    {
        auto it = str.find(k);
        return it == str.end() ? "" : it->second;
    }
};

static void skipWs(const std::string &j, size_t &i)
{
    while (i < j.size() && (j[i] == ' ' || j[i] == '\t' || j[i] == '\r' || j[i] == '\n')) ++i;
}

static bool readString(const std::string &j, size_t &i, std::string &out)
{
    if (i >= j.size() || j[i] != '"') return false;
    ++i;
    out.clear();
    while (i < j.size() && j[i] != '"')
    {
        char c = j[i++];
        if (c == '\\' && i < j.size())
        {
            char e = j[i++];
            if (e == 'n') out += '\n';
            else if (e == 't') out += '\t';
            else if (e == 'r') out += '\r';
            else if (e == 'u' && i + 4 <= j.size())
            {
                unsigned v = (unsigned)strtoul(j.substr(i, 4).c_str(), NULL, 16);
                i += 4;
                if (v < 0x80) out += (char)v;
                else if (v < 0x800) { out += (char)(0xC0 | (v >> 6)); out += (char)(0x80 | (v & 0x3F)); }
                else { out += (char)(0xE0 | (v >> 12)); out += (char)(0x80 | ((v >> 6) & 0x3F)); out += (char)(0x80 | (v & 0x3F)); }
            }
            else out += e;
        }
        else out += c;
    }
    if (i >= j.size()) return false;
    ++i;
    return true;
}

static bool readNumber(const std::string &j, size_t &i, long long &out)
{
    size_t st = i;
    if (i < j.size() && (j[i] == '-' || j[i] == '+')) ++i;
    while (i < j.size() && ((j[i] >= '0' && j[i] <= '9') || j[i] == '.')) ++i;
    if (i == st) return false;
    out = (long long)strtod(j.substr(st, i - st).c_str(), NULL);
    return true;
}

static bool parseCmd(const std::string &j, Cmd &c)
{
    size_t i = 0;
    skipWs(j, i);
    if (i >= j.size() || j[i] != '{') return false;
    ++i;
    while (true)
    {
        skipWs(j, i);
        if (i < j.size() && j[i] == '}') return true;
        std::string key;
        if (!readString(j, i, key)) return false;
        skipWs(j, i);
        if (i >= j.size() || j[i] != ':') return false;
        ++i;
        skipWs(j, i);
        if (i >= j.size()) return false;
        if (j[i] == '"')
        {
            std::string v;
            if (!readString(j, i, v)) return false;
            c.str[key] = v;
        }
        else if (j[i] == '[')
        {
            ++i;
            std::vector<int> v;
            while (true)
            {
                skipWs(j, i);
                if (i < j.size() && j[i] == ']') { ++i; break; }
                long long x;
                if (!readNumber(j, i, x)) return false;
                v.push_back((int)x);
                skipWs(j, i);
                if (i < j.size() && j[i] == ',') ++i;
            }
            c.arr[key] = v;
        }
        else if (j.compare(i, 4, "true") == 0) { c.num[key] = 1; i += 4; }
        else if (j.compare(i, 5, "false") == 0) { c.num[key] = 0; i += 5; }
        else if (j.compare(i, 4, "null") == 0) { i += 4; }
        else
        {
            long long x;
            if (!readNumber(j, i, x)) return false;
            c.num[key] = x;
        }
        skipWs(j, i);
        if (i < j.size() && j[i] == ',') { ++i; continue; }
        skipWs(j, i);
        if (i < j.size() && j[i] == '}') return true;
        return false;
    }
}

// ---------------------------------------------------------------- devices

struct Receiver
{
    std::string rid;
    std::string path;
    int type;
    int minId;
    int maxId;
    rf21x_Device dev;
    int missing = 0;  // scans in a row that did not find this USB device
    std::mutex lock;  // one vendor call at a time per receiver
};

static std::mutex g_table;
static std::map<std::string, Receiver *> g_receivers;
static std::atomic<bool> g_quit(false);

struct DeviceInfo
{
    std::string path, serial, product, manufacturer;
    unsigned short vid, pid;
    bool receiver;
};

static std::vector<DeviceInfo> enumerateDevices()
{
    std::vector<DeviceInfo> out;
    struct hid_device_info *devs = hid_enumerate(RECEIVER_VID, 0);
    for (struct hid_device_info *d = devs; d; d = d->next)
    {
        DeviceInfo info;
        info.path = d->path ? d->path : "";
        info.serial = wideToUtf8(d->serial_number);
        info.product = wideToUtf8(d->product_string);
        info.manufacturer = wideToUtf8(d->manufacturer_string);
        info.vid = d->vendor_id;
        info.pid = d->product_id;
        info.receiver = d->product_id == RECEIVER_PID ||
                        (d->product_string && wcscmp(d->product_string, RECEIVER_PRODUCT) == 0);
        out.push_back(info);
    }
    hid_free_enumeration(devs);
    return out;
}

static std::string portFor(const std::string &path)
{
    return "hid://path:" + path;
}

static Receiver *findReceiver(const std::string &rid)
{
    std::lock_guard<std::mutex> lock(g_table);
    auto it = g_receivers.find(rid);
    return it == g_receivers.end() ? NULL : it->second;
}

static void closeReceiver(Receiver *r)
{
    {
        std::lock_guard<std::mutex> lock(r->lock);
        if (r->dev)
        {
            rf21x_close(r->dev);
            rf21x_destoryDevice(r->dev);
            r->dev = NULL;
        }
    }
    delete r;
}

static std::string hexBytes(const unsigned char *b, int n)
{
    std::string s;
    char t[4];
    for (int i = 0; i < n; ++i)
    {
        snprintf(t, sizeof(t), i ? " %02X" : "%02X", b[i]);
        s += t;
    }
    return s;
}

static void pollLoop()
{
    rf21x_Message msg = rf21x_createMessageBuffer();
    long long lastScan = 0;
    while (!g_quit)
    {
        std::vector<Receiver *> list;
        {
            std::lock_guard<std::mutex> lock(g_table);
            for (auto &kv : g_receivers) list.push_back(kv.second);
        }
        bool any = false;
        for (Receiver *r : list)
        {
            // Drain everything this receiver queued.
            for (int k = 0; k < 64; ++k)
            {
                std::string line;
                {
                    std::lock_guard<std::mutex> lock(r->lock);
                    if (!r->dev || !rf21x_getMessage(r->dev, msg)) break;
                    unsigned char *raw = NULL;
                    int len = 0;
                    rf21x_getRawData(msg, &raw, &len);
                    const char *data = rf21x_getData(msg);
                    line = "{\"ev\":\"msg\",\"rid\":" + jsonStr(r->rid) +
                           ",\"t\":" + std::to_string(nowMs()) +
                           ",\"mtype\":" + std::to_string(rf21x_getMessageType(msg)) +
                           ",\"keypad\":" + std::to_string(rf21x_getKeypadId(msg)) +
                           ",\"data\":" + jsonStr(data ? data : "") +
                           ",\"quizType\":" + std::to_string(rf21x_getQuizType(msg)) +
                           ",\"quizNumber\":" + std::to_string(rf21x_getQuizNumber(msg)) +
                           ",\"stamp\":" + std::to_string(rf21x_getTimeStamp(msg)) +
                           ",\"raw\":" + jsonStr(raw && len > 0 ? hexBytes(raw, len) : "") + "}";
                }
                emit(line);
                any = true;
            }
            for (int k = 0; k < 16; ++k)
            {
                char dropped[256];
                {
                    std::lock_guard<std::mutex> lock(r->lock);
                    if (!r->dev || !rf21x_takeDropped(r->dev, dropped, sizeof(dropped))) break;
                }
                const char *sp = strchr(dropped, ' ');
                std::string why = sp ? std::string(dropped, sp - dropped) : std::string(dropped);
                emit("{\"ev\":\"rx\",\"rid\":" + jsonStr(r->rid) +
                     ",\"t\":" + std::to_string(nowMs()) +
                     ",\"why\":" + jsonStr(why) +
                     ",\"raw\":" + jsonStr(sp ? sp + 1 : "") + "}");
                any = true;
            }
        }
        // Once a second: a receiver whose USB device is missing from three scans in
        // a row is closed and reported. One missed scan is not enough: Windows can
        // drop a device from one enumeration while it is busy.
        long long t = nowMs();
        if (t - lastScan >= 1000 && !list.empty())
        {
            lastScan = t;
            std::vector<DeviceInfo> devs = enumerateDevices();
            std::vector<Receiver *> gone;
            {
                std::lock_guard<std::mutex> lock(g_table);
                for (auto it = g_receivers.begin(); it != g_receivers.end();)
                {
                    bool present = false;
                    for (const DeviceInfo &d : devs)
                        if (d.path == it->second->path) { present = true; break; }
                    it->second->missing = present ? 0 : it->second->missing + 1;
                    if (it->second->missing >= 3)
                    {
                        gone.push_back(it->second);
                        it = g_receivers.erase(it);
                    }
                    else ++it;
                }
            }
            for (Receiver *r : gone)
            {
                std::string rid = r->rid;
                closeReceiver(r);
                // How many 10C4 devices the last scan saw: 0 means the scan itself
                // found nothing, more means the path no longer matched.
                emit("{\"ev\":\"gone\",\"rid\":" + jsonStr(rid) +
                     ",\"seen\":" + std::to_string(devs.size()) + "}");
            }
        }
        if (!any) std::this_thread::sleep_for(std::chrono::milliseconds(2));
    }
    rf21x_destoryMessageBuffer(msg);
}

// ---------------------------------------------------------------- commands

static std::string replyHead(const Cmd &c, bool ok)
{
    std::string s = "{\"ev\":\"reply\"";
    if (c.has("seq")) s += ",\"seq\":" + std::to_string(c.n("seq", 0));
    s += ",\"cmd\":" + jsonStr(c.s("cmd"));
    s += ok ? ",\"ok\":true" : ",\"ok\":false";
    return s;
}

static void replyError(const Cmd &c, const std::string &error)
{
    emit(replyHead(c, false) + ",\"error\":" + jsonStr(error) + "}");
}

static void cmdList(const Cmd &c)
{
    std::vector<DeviceInfo> devs = enumerateDevices();
    std::map<std::string, std::string> openByPath;
    {
        std::lock_guard<std::mutex> lock(g_table);
        for (auto &kv : g_receivers) openByPath[kv.second->path] = kv.first;
    }
    std::string s = replyHead(c, true) + ",\"devices\":[";
    for (size_t i = 0; i < devs.size(); ++i)
    {
        const DeviceInfo &d = devs[i];
        char ids[32];
        snprintf(ids, sizeof(ids), "%04X:%04X", d.vid, d.pid);
        if (i) s += ",";
        s += "{\"path\":" + jsonStr(d.path) + ",\"serial\":" + jsonStr(d.serial) +
             ",\"product\":" + jsonStr(d.product) + ",\"manufacturer\":" + jsonStr(d.manufacturer) +
             ",\"usb\":" + jsonStr(ids) + ",\"receiver\":" + (d.receiver ? "true" : "false");
        auto it = openByPath.find(d.path);
        if (it != openByPath.end()) s += ",\"rid\":" + jsonStr(it->second);
        s += "}";
    }
    emit(s + "]}");
}

static void cmdOpen(const Cmd &c)
{
    std::string rid = c.s("rid"), path = c.s("path");
    int type = (int)c.n("type", RF21X_DT_RF219);
    int minId = (int)c.n("min", 1), maxId = (int)c.n("max", 40);
    if (rid.empty() || path.empty()) return replyError(c, "rid and path are required");
    if (findReceiver(rid)) return replyError(c, "already open");
    {
        std::lock_guard<std::mutex> lock(g_table);
        for (auto &kv : g_receivers)
            if (kv.second->path == path) return replyError(c, "this receiver is already open as " + kv.first);
    }
    rf21x_Device dev = rf21x_createDevice(type);
    if (!dev) return replyError(c, "unknown device type");
    long long t0 = nowMs();
    // "skip305":1 = a 317 only: no 303S/305V probe first (faster open).
    rf21x_setSkip305v((int)c.n("skip305", 0));
    bool opened = rf21x_open(dev, portFor(path).c_str(), minId, maxId);
    rf21x_setSkip305v(0);
    if (!opened)
    {
        rf21x_destoryDevice(dev);
        return replyError(c, "open failed");
    }
    Receiver *r = new Receiver();
    r->rid = rid;
    r->path = path;
    r->type = type;
    r->minId = minId;
    r->maxId = maxId;
    r->dev = dev;
    {
        std::lock_guard<std::mutex> lock(g_table);
        g_receivers[rid] = r;
    }
    emit(replyHead(c, true) + ",\"rid\":" + jsonStr(rid) + ",\"ms\":" + std::to_string(nowMs() - t0) + "}");
}

static void cmdClose(const Cmd &c)
{
    Receiver *r = NULL;
    {
        std::lock_guard<std::mutex> lock(g_table);
        auto it = g_receivers.find(c.s("rid"));
        if (it != g_receivers.end()) { r = it->second; g_receivers.erase(it); }
    }
    if (!r) return replyError(c, "not open");
    closeReceiver(r);
    emit(replyHead(c, true) + "}");
}

// Runs one vendor call on an open receiver, under its lock.
template <typename F>
static void onReceiver(const Cmd &c, F fn)
{
    Receiver *r = findReceiver(c.s("rid"));
    if (!r) return replyError(c, "not open");
    std::string extra;
    bool ok;
    {
        std::lock_guard<std::mutex> lock(r->lock);
        if (!r->dev) return replyError(c, "not open");
        ok = fn(r, extra);
    }
    emit(replyHead(c, ok) + extra + "}");
}

// Serial-number commands work on an open receiver, or on a closed one by path
// (the vendor opens the port itself when it is not open).
template <typename F>
static void onReceiverOrPath(const Cmd &c, F fn)
{
    if (!c.s("rid").empty()) return onReceiver(c, [&](Receiver *r, std::string &extra) {
        return fn(r->dev, portFor(r->path), extra);
    });
    std::string path = c.s("path");
    if (path.empty()) return replyError(c, "rid or path is required");
    rf21x_Device dev = rf21x_createDevice((int)c.n("type", RF21X_DT_RF219));
    if (!dev) return replyError(c, "unknown device type");
    std::string extra;
    bool ok = fn(dev, portFor(path), extra);
    rf21x_close(dev);
    rf21x_destoryDevice(dev);
    emit(replyHead(c, ok) + extra + "}");
}

const char *rf21x_lastSnReply();

static void handle(const std::string &line)
{
    Cmd c;
    if (!parseCmd(line, c)) return emit("{\"ev\":\"reply\",\"ok\":false,\"error\":\"bad json\"}");
    std::string cmd = c.s("cmd");
    if (cmd == "list") return cmdList(c);
    if (cmd == "open") return cmdOpen(c);
    if (cmd == "close") return cmdClose(c);
    if (cmd == "start")
        return onReceiver(c, [&](Receiver *r, std::string &) {
            return rf21x_startQuiz(r->dev, (int)c.n("quiz", RF21X_QT_Single), (int)c.n("p1", -1),
                                   (int)c.n("p2", -1), (int)c.n("newQuiz", 1)) != 0;
        });
    if (cmd == "stop")
        return onReceiver(c, [&](Receiver *r, std::string &) { return rf21x_stopQuiz(r->dev) != 0; });
    if (cmd == "setId")
        return onReceiver(c, [&](Receiver *r, std::string &) {
            return rf21x_setKeypadId(r->dev, (int)c.n("keypad", -1)) != 0;
        });
    if (cmd == "direct")
        return onReceiver(c, [&](Receiver *r, std::string &) {
            unsigned char buf[256] = {0};
            auto it = c.arr.find("code");
            if (it != c.arr.end())
                for (size_t i = 0; i < it->second.size() && i < sizeof(buf); ++i)
                    buf[i] = (unsigned char)it->second[i];
            return rf21x_startQuizDirectly(r->dev, (int)c.n("quiz", 0), buf) != 0;
        });
    if (cmd == "readSn")
        return onReceiverOrPath(c, [&](rf21x_Device dev, const std::string &port, std::string &extra) {
            char sn[64] = {0};
            bool ok = rf21x_readDeviceSerialNumber(dev, port.c_str(), sn, sizeof(sn), (int)c.n("isDefault", 0)) != 0;
            if (ok) extra = ",\"sn\":" + jsonStr(sn);
            else extra = ",\"raw\":" + jsonStr(rf21x_lastSnReply());
            return ok;
        });
    if (cmd == "writeSn")
        return onReceiverOrPath(c, [&](rf21x_Device dev, const std::string &port, std::string &) {
            std::string sn = c.s("sn");
            if (sn.size() != 8 || sn.find_first_not_of("0123456789") != std::string::npos) return false;
            return rf21x_writeDeviceSerialNumber(dev, port.c_str(), sn.c_str()) != 0;
        });
    if (cmd == "resetSn")
        return onReceiverOrPath(c, [&](rf21x_Device dev, const std::string &port, std::string &) {
            return rf21x_resetDeviceSerialNumber(dev, port.c_str()) != 0;
        });
    if (cmd == "quit")
    {
        g_quit = true;
        return emit(replyHead(c, true) + "}");
    }
    replyError(c, "unknown command");
}

int main()
{
    std::ios::sync_with_stdio(false);
    emit(std::string("{\"ev\":\"ready\",\"version\":") + jsonStr(VERSION) + "}");
    std::thread poller(pollLoop);
    std::string line;
    // stdin closing (the runner quit or crashed) ends the helper too.
    while (!g_quit && std::getline(std::cin, line))
    {
        if (!line.empty() && line.back() == '\r') line.pop_back();
        if (line.empty()) continue;
        handle(line);
    }
    g_quit = true;
    poller.join();
    std::vector<Receiver *> all;
    {
        std::lock_guard<std::mutex> lock(g_table);
        for (auto &kv : g_receivers) all.push_back(kv.second);
        g_receivers.clear();
    }
    for (Receiver *r : all) closeReceiver(r);
    return 0;
}
