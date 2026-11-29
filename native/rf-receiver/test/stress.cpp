// עומס על הקליטה של RF219: שני ריסיברים, כל אחד עם חוט "USB" שמזרים חבילות לחיצה
// בחתיכות אקראיות (כמו קריאות HID של עד 64 בתים), וחוט שמושך הודעות במקביל.
#include "rf219.h"
#include <cstdio>
#include <thread>
#include <atomic>
#include <random>
#include <vector>
#include <chrono>
struct T : RF219 {
  T(){ _type = QT_Single; }
  void feed(const unsigned char*d,int n){ dataRecvEvent(0,(unsigned char*)d,n);} };
static void pkt(std::vector<unsigned char>&v, int id, int key, unsigned ts){
  std::vector<unsigned char> body={0x32,(unsigned char)(id%8),(unsigned char)(id/8),(unsigned char)key,
    (unsigned char)(ts>>16),(unsigned char)(ts>>8),(unsigned char)ts};
  v.push_back(0x27);v.push_back(0xA5);v.push_back(body.size());int x=0;for(auto b:body){v.push_back(b);x^=b;} v.push_back(x&0xff);}
int main(int argc,char**argv){
  const int N = argc>1?atoi(argv[1]):300000;
  const bool junk = argc>2;
  T rx[2]; std::atomic<bool> done[2]={{false},{false}};
  long got[2]={0,0}, bad[2]={0,0}, outOfOrder[2]={0,0}; long junkPk[2]={0,0};
  auto t0=std::chrono::steady_clock::now();
  std::vector<std::thread> th;
  for(int r=0;r<2;r++){
    th.emplace_back([&,r]{ std::mt19937 g(r+7); std::vector<unsigned char> s;
      for(int i=0;i<N;i++){ pkt(s,(i%650)+1,(i%7)+1,i);
        if(junk && g()%50==0){ s.push_back(0x27); s.push_back(0x13); junkPk[r]++; } }
      size_t p=0; while(p<s.size()){ size_t n=1+g()%64; if(p+n>s.size()) n=s.size()-p; rx[r].feed(s.data()+p,(int)n); p+=n; }
      done[r]=true; });
    th.emplace_back([&,r]{ RF21xMessage m; long expect=0;
      for(;;){ bool any=false; while(rx[r].getMessage(m)){ any=true; got[r]++;
          int id=m.keypadId; char c=m.data.empty()?'?':m.data[0];
          if(id<1||id>650||c<'A'||c>'G') bad[r]++;
          else { long i=(long)m.TimeStamp; if(i!=expect) outOfOrder[r]++; expect=i+1; } }
        if(!any){ if(done[r]){ if(!rx[r].getMessage(m)) break; else { got[r]++; } } std::this_thread::yield(); } } });
  }
  for(auto&t:th) t.join();
  double ms=std::chrono::duration<double,std::milli>(std::chrono::steady_clock::now()-t0).count();
  for(int r=0;r<2;r++){ std::string d; long dropped=0; while(rx[r].takeDropped(d)) dropped++;
    printf("rx%d: sent=%d got=%ld bad=%ld outOfOrder=%ld junkInserted=%ld droppedLog=%ld\n",r,N,got[r],bad[r],outOfOrder[r],junkPk[r],dropped); }
  printf("%.0f ms, %.0f presses/sec total\n",ms,2.0*N/(ms/1000));
}
