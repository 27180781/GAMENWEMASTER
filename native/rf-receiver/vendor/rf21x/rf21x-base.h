#ifndef __RF21X_BASE_H__
#define __RF21X_BASE_H__

#include <string>
#include <map>
#include <deque>

#include "rf21x.h"
#include "tinythread.h"

class RF21x : public AbstractRF21x
{
public:
    virtual bool getMessage(RF21xMessage &message);
    // Bytes the receiver sent that did not become a message (an unknown reply,
    // bytes skipped by the checksum), as "<why> XX XX ..", oldest first.
    bool takeDropped(std::string &line);

protected:
    static const char* _teacherMessagesString[12];
    void _executeMessageEvent(const RF21xMessage &message);
    void _noteDropped(const char *why, const unsigned char *data, int length);

private:
    tthread::mutex _mutexMessage;
    std::deque<RF21xMessage> _messageFifo;
    tthread::mutex _mutexDropped;
    std::deque<std::string> _droppedFifo;
};

void tic();
double toc();


#endif
