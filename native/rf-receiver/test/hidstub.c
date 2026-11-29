#include <stddef.h>
void* hid_open_path(const char*p){return 0;} int hid_write(void*d,const unsigned char*b,size_t n){return -1;}
int hid_read_timeout(void*d,unsigned char*b,size_t n,int ms){return -1;} int hid_read(void*d,unsigned char*b,size_t n){return -1;}
void hid_close(void*d){} int hid_send_feature_report(void*d,const unsigned char*b,size_t n){return -1;}
int hid_init(void){return 0;} int hid_exit(void){return 0;} void* hid_enumerate(unsigned short a,unsigned short b){return 0;}
void hid_free_enumeration(void*e){} int hid_set_nonblocking(void*d,int n){return 0;} void* hid_open(unsigned short a,unsigned short b,const wchar_t*s){return 0;}
int hid_get_feature_report(void*d,unsigned char*b,size_t n){return -1;}
