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
    return image.Save(wide(path).c_str(),&png,nullptr)==Ok;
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
// PlaySound replaces all earlier clips in the process. Each slot owns
// a stable PCM buffer and header until its own output device releases it.
struct TurnPlayer {
    HWAVEOUT device=nullptr;
    WAVEHDR header{};
    std::vector<short> samples;
    ULONGLONG until=0;

    bool stop() {
        if(!device) return true;
        if(header.dwFlags & WHDR_PREPARED) {
            if(!(header.dwFlags & WHDR_DONE)) waveOutReset(device);
            if(waveOutUnprepareHeader(device,&header,sizeof(header))!=MMSYSERR_NOERROR) return false;
        }
        until=0;
        header={};
        return true;
    }
    void replace(const short* pcm,size_t count) {
        if(!stop() || !count) return;
        if(!device) {
            WAVEFORMATEX format{WAVE_FORMAT_PCM,1,24000,48000,2,16,0};
            if(waveOutOpen(&device,WAVE_MAPPER,&format,0,0,CALLBACK_NULL)!=MMSYSERR_NOERROR) {
                device=nullptr;
                return;
            }
        }
        samples.assign(pcm,pcm+count);
        header.lpData=reinterpret_cast<LPSTR>(samples.data());
        header.dwBufferLength=DWORD(samples.size()*sizeof(short));
        if(waveOutPrepareHeader(device,&header,sizeof(header))!=MMSYSERR_NOERROR) return;
        if(waveOutWrite(device,&header,sizeof(header))==MMSYSERR_NOERROR)
            until=GetTickCount64()+count/24+90;
    }
    ~TurnPlayer() {
        if(device && stop()) waveOutClose(device);
    }
};
extern "C" void qilu_sound(int track,int gain,int slot,const short* pcm,size_t count) {
    static TurnPlayer players[4];
    if(track<0) {
        for(auto& p:players) p.stop();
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
    } else if(music && gain!=level) volume(restore?gain*2/5:gain);
    level=gain;
    if(slot<0 || slot>=4) return;
    players[slot].replace(pcm,count);
    if(!music) return;
    if(restore) { KillTimer(nullptr,restore); restore=0; }
    ULONGLONG end=0, now=GetTickCount64();
    for(const auto& p:players) end=max(end,p.until);
    if(end>now) restore=SetTimer(nullptr,0,UINT(end-now),restoreVolume);
    volume(restore?level*2/5:level);
}
