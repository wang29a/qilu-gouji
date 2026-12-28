// Win32 services only. Rust owns the window, GPU, timer and game state.
#define NOMINMAX
#include <windows.h>
#include <algorithm>
using std::min; using std::max;
#include <gdiplus.h>
#include <mmsystem.h>
#include <algorithm>
#include <cmath>
#include <string>
#include <vector>

using namespace Gdiplus;
using std::wstring;
static wstring root;

static wstring wide(const char* s) {
    int n=MultiByteToWideChar(CP_UTF8,0,s,-1,nullptr,0);
    wstring out(n,L'\0');
    if(n) MultiByteToWideChar(CP_UTF8,0,s,-1,out.data(),n);
    if(n) out.pop_back();
    return out;
}
extern "C" void qilu_error() {
    MessageBoxW(nullptr,L"请完整解压游戏并更新显卡驱动。错误记录位于 %TEMP%\\QiluGouji-error.log。",
                L"齐鲁够级 · 无法运行",MB_ICONERROR);
}
extern "C" bool qilu_assets(const wchar_t* dir) {
    root=wstring(dir)+L"\\";
    static ULONG_PTR token=0;
    GdiplusStartupInput input;
    return token || GdiplusStartup(&token,&input,nullptr)==Ok;
}

// Convert premultiplied Windows BGRA to the renderer's premultiplied RGBA.
static BYTE* pixels(Bitmap& image,int* w,int* h) {
    *w=image.GetWidth(); *h=image.GetHeight();
    Rect rect(0,0,*w,*h);
    BitmapData data{};
    if(!*w || !*h || image.LockBits(&rect,ImageLockModeRead,PixelFormat32bppPARGB,&data)!=Ok)
        return nullptr;
    auto out=static_cast<BYTE*>(malloc(size_t(*w)*(*h)*4));
    if(out) for(int y=0;y<*h;y++) {
        auto src=static_cast<BYTE*>(data.Scan0)+y*data.Stride;
        auto row=out+y*(*w)*4;
        memcpy(row,src,*w*4);
        for(int x=0;x<*w;x++) std::swap(row[4*x],row[4*x+2]);
    }
    image.UnlockBits(&data);
    return out;
}
extern "C" BYTE* qilu_bitmap(const char* key,double size,double limit,bool bold,int* w,int* h) {
    auto name=wide(key);
    if(size<=0) {
        Bitmap image((root+name).c_str());
        return pixels(image,w,h);
    }
    FontFamily chinese(L"Microsoft YaHei");
    const auto family=chinese.IsAvailable()? &chinese : FontFamily::GenericSansSerif();
    const int style=bold?FontStyleBold:FontStyleRegular;
    Bitmap scratch(1,1,PixelFormat32bppPARGB);
    Graphics measure(&scratch);
    measure.SetTextRenderingHint(TextRenderingHintAntiAliasGridFit);
    auto bounds=[&](float pt) {
        Font font(family,pt,style,UnitPixel);
        RectF r;
        measure.MeasureString(name.c_str(),-1,&font,PointF(0,0),StringFormat::GenericTypographic(),&r);
        return r;
    };
    auto r=bounds(float(size));
    if(limit>0 && r.Width>limit) { size*=limit/r.Width; r=bounds(float(size)); }
    Bitmap img(int(ceil(r.Width))+6,int(ceil(r.Height))+6,PixelFormat32bppPARGB);
    {
        Graphics g(&img);
        g.Clear(Color(0,0,0,0));
        g.SetTextRenderingHint(TextRenderingHintAntiAliasGridFit);
        Font font(family,float(size),style,UnitPixel);
        SolidBrush white(Color(255,255,255,255));
        g.DrawString(name.c_str(),-1,&font,PointF(3-r.X,3-r.Y),StringFormat::GenericTypographic(),&white);
    }
    return pixels(img,w,h);
}
extern "C" bool qilu_png(const char* path,BYTE* data,int w,int h) {
    Bitmap image(w,h,w*4,PixelFormat32bppPARGB,data);
    const CLSID png={0x557cf406,0x1a04,0x11d3,{0x9a,0x73,0x00,0x00,0xf8,0x1e,0xf3,0x2e}};
    return image.Save(wide(path).c_str(),&png)==Ok;
}

static int music=0, level=0;
static UINT_PTR restore=0;
static void volume(int gain) {
    auto cmd=L"setaudio qilu volume to "+std::to_wstring(gain);
    mciSendStringW(cmd.c_str(),nullptr,0,nullptr);
}
static void CALLBACK restoreVolume(HWND,UINT,UINT_PTR id,DWORD) {
    KillTimer(nullptr,id);
    if(restore==id) { restore=0; if(music) volume(level); }
}
extern "C" void qilu_sound(int track,int gain,const short* pcm,size_t count) {
    static std::vector<BYTE> wav;
    if(track<0) {
        if(!wav.empty()) { PlaySoundW(nullptr,nullptr,0); wav.clear(); }
        if(restore) { KillTimer(nullptr,restore); restore=0; }
        track=0;
    }
    if(track!=music) {
        if(music) mciSendStringW(L"close qilu",nullptr,0,nullptr);
        music=track;
        if(music) {
            auto cmd=L"open \""+root+(track==1?L"lake.mp3":L"table.mp3")+L"\" type mpegvideo alias qilu";
            if(!mciSendStringW(cmd.c_str(),nullptr,0,nullptr)) {
                volume(gain);
                mciSendStringW(L"play qilu repeat",nullptr,0,nullptr);
            }
        }
    } else if(music && gain!=level) volume(gain);
    level=gain;
    if(!count) return;
    PlaySoundW(nullptr,nullptr,0);
    // 24 kHz mono, signed 16-bit PCM.
    static const BYTE header[44]={'R','I','F','F',0,0,0,0,'W','A','V','E','f','m','t',' ',
        16,0,0,0,1,0,1,0,192,93,0,0,128,187,0,0,2,0,16,0,'d','a','t','a',0,0,0,0};
    wav.assign(header,header+44);
    DWORD bytes=DWORD(count*2), total=bytes+36;
    memcpy(wav.data()+4,&total,4); memcpy(wav.data()+40,&bytes,4);
    auto start=reinterpret_cast<const BYTE*>(pcm);
    wav.insert(wav.end(),start,start+bytes);
    if(PlaySoundW(reinterpret_cast<LPCWSTR>(wav.data()),nullptr,SND_MEMORY|SND_ASYNC|SND_NODEFAULT) && music) {
        if(restore) KillTimer(nullptr,restore);
        restore=SetTimer(nullptr,0,UINT(count/24+90),restoreVolume);
        if(restore) volume(level*2/5);
    }
}
