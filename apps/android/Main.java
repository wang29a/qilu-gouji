package com.qilugouji.offline;

import android.app.Activity;
import android.content.res.AssetFileDescriptor;
import android.graphics.*;
import android.media.MediaPlayer;
import android.media.AudioTrack;
import android.media.AudioFormat;
import android.media.AudioAttributes;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import android.os.*;
import android.util.AtomicFile;
import android.view.*;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.concurrent.Executors;
import java.util.concurrent.ExecutorService;

public final class Main extends Activity {
    static { System.loadLibrary("qilu_android"); }
    private native String step(String script, String input, int left, int top);
    private native void attach(Surface surface, int width, int height);
    private native void close();
    private final ExecutorService queue=Executors.newSingleThreadExecutor();
    private final Handler ui=new Handler(Looper.getMainLooper());
    private boolean initialized;
    private float musicGain=1;
    private int fps=60;
    private long lastAnimation, lastHaptic;
    private Board board;
    private AtomicFile storage, backup, hand;
    // Engine queue only. Never rotate an unreadable primary over the last
    // accepted checkpoint, including when the user chooses 恢复备份.
    private byte[] accepted;
    private final AudioTrack[] players=new AudioTrack[4];
    private final long[] playingUntil=new long[players.length];
    private MediaPlayer music;
    private String currentSong="";
    private final Runnable restoreMusic=()->volume(.16f);
    private final HashMap<String,short[]> clips=new HashMap<>();
    private boolean ticking, destroyed;
    private boolean painting, sleeping;
    private final Runnable drawNext=()->{
        if(!sleeping&&!destroyed&&!painting&&board.getWidth()>0&&board.getHeight()>0) {
            lastAnimation=SystemClock.uptimeMillis();
            painting=true;
            send("frame",0,0);
        }
    };
    private boolean polling;
    private final Runnable poll=()->{
        polling=false;
        if(!sleeping&&!destroyed&&board.ready)send("network",0,0);
    };
    private void schedulePoll(boolean active){
        if(!active){ui.removeCallbacks(poll);polling=false;}
        else if(!polling&&!destroyed&&!sleeping){polling=true;ui.postDelayed(poll,35);}
    }
    private String turn="";
    private final Runnable tick=()->{ticking=false; send("tick",0,0);};

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        Window window=getWindow();
        if(Build.VERSION.SDK_INT>=28) {
            WindowManager.LayoutParams lp=window.getAttributes();
            lp.layoutInDisplayCutoutMode=Build.VERSION.SDK_INT>=30
                ? WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
                : WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            window.setAttributes(lp);
        }
        if(Build.VERSION.SDK_INT>=30) window.setDecorFitsSystemWindows(false);
        window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        window.setStatusBarColor(Color.TRANSPARENT);
        window.setNavigationBarColor(Color.TRANSPARENT);
        if(Build.VERSION.SDK_INT>=29) {
            window.setStatusBarContrastEnforced(false);
            window.setNavigationBarContrastEnforced(false);
        }
        storage=new AtomicFile(new File(getFilesDir(),"solo.json"));
        backup=new AtomicFile(new File(getFilesDir(),"solo.bak"));
        hand=new AtomicFile(new File(getFilesDir(),"solo.hand"));
        board=new Board();
        board.setOnApplyWindowInsetsListener((v,insets)->{
            // Only controls are inset. Revealing the transient system bars must
            // not resize the hand or cancel an in-progress gesture.
            int left=0,top=0,right=0,bottom=0;
            if(Build.VERSION.SDK_INT>=30){
                android.graphics.Insets safe=insets.getInsets(WindowInsets.Type.displayCutout()|WindowInsets.Type.captionBar());
                left=safe.left; top=safe.top; right=safe.right; bottom=safe.bottom;
            } else if(Build.VERSION.SDK_INT>=28 && insets.getDisplayCutout()!=null) {
                DisplayCutout cut=insets.getDisplayCutout();
                left=cut.getSafeInsetLeft(); top=cut.getSafeInsetTop();
                right=cut.getSafeInsetRight(); bottom=cut.getSafeInsetBottom();
            }
            if(Build.VERSION.SDK_INT>=29) bottom=Math.max(bottom,insets.getMandatorySystemGestureInsets().bottom);
            v.setPadding(left,top,right,bottom);
            return insets;
        });
        setContentView(board);
        immersive();
    }

    private void immersive() {
        if(Build.VERSION.SDK_INT>=30) {
            WindowInsetsController controller=getWindow().getInsetsController();
            if(controller!=null) {
                controller.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                controller.hide(WindowInsets.Type.statusBars()|WindowInsets.Type.navigationBars());
            }
        } else {
            getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                |View.SYSTEM_UI_FLAG_LAYOUT_STABLE|View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                |View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN|View.SYSTEM_UI_FLAG_FULLSCREEN|View.SYSTEM_UI_FLAG_HIDE_NAVIGATION);
        }
    }

    @Override public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        if(focused) immersive();
    }

    private static String read(AtomicFile file) {
        try {
            String raw=new String(file.readFully(),StandardCharsets.UTF_8);
            return raw.trim().isEmpty()?"invalid":raw;
        } catch(FileNotFoundException e) {
            return file.getBaseFile().exists()?"invalid":"";
        } catch(IOException e) {
            return "invalid";
        }
    }
    private static void write(AtomicFile file,byte[] data) throws IOException {
        FileOutputStream stream=file.startWrite();
        try {
            stream.write(data);
            file.finishWrite(stream);
        } catch(IOException e) {
            file.failWrite(stream);
            throw e;
        }
    }

    private void send(String type, float x, float y) {
        send(type,x,y,null);
    }
    private void send(String type, float x, float y, float[] history) {
        int w=board.getWidth()-board.getPaddingLeft()-board.getPaddingRight();
        int h=board.getHeight()-board.getPaddingTop()-board.getPaddingBottom();
        if(w<=0 || h<=0 || destroyed || (!board.ready && !type.equals("suspend"))) return;
        int left=board.getPaddingLeft(),top=board.getPaddingTop();
        float density=getResources().getDisplayMetrics().density;
        final int layout=board.revision;
        JSONArray edges=new JSONArray().put(board.getPaddingLeft()).put(board.getPaddingTop())
            .put(board.getPaddingRight()).put(board.getPaddingBottom());
        queue.execute(()->{
            try {
                String raw="", script=null;
                if(!initialized) {
                    try (InputStream in=getAssets().open("game.js"); ByteArrayOutputStream out=new ByteArrayOutputStream()) {
                        byte[] buf=new byte[16384];
                        for(int n;(n=in.read(buf))!=-1;) out.write(buf,0,n);
                        script=out.toString("UTF-8");
                    }
                    raw=read(storage);
                    if(raw.isEmpty() && !read(backup).isEmpty())raw="invalid";
                }
                JSONArray args=new JSONArray().put(initialized?type:"load").put(w).put(h).put(x).put(y)
                    .put(raw).put(edges).put(SystemClock.uptimeMillis()).put(density).put(true);
                if(history!=null)args.put(new JSONArray(history));
                if(!initialized && !raw.isEmpty() && hand.getBaseFile().length()<=8192)
                    args.put(11,read(hand));
                JSONObject result=new JSONObject(step(script,args.toString(),left,top));
                if(!initialized && result.optBoolean("damaged")) {
                    String previous=read(backup);
                    if(!previous.isEmpty()) {
                        args.put(0,"backup").put(5,previous);
                        result=new JSONObject(step(null,args.toString(),left,top));
                    }
                } else if(!initialized && !raw.isEmpty()) {
                    accepted=raw.getBytes(StandardCharsets.UTF_8);
                }
                final JSONObject frame=result;
                initialized=true;
                if(frame.optBoolean("idleNetwork")){ui.post(()->schedulePoll(true));return;}
                if(frame.optBoolean("unchangedDrag"))return;
                try {
                    if(frame.has("save")) {
                        byte[] data=frame.getString("save").getBytes(StandardCharsets.UTF_8);
                        if(accepted!=null)write(backup,accepted);
                        write(storage,data);
                        accepted=data;
                        hand.delete();
                    } else if(frame.has("handDraft")) {
                        write(hand,frame.getString("handDraft").getBytes(StandardCharsets.UTF_8));
                    }
                } catch(IOException e) {
                    ui.post(()->send("saveError",0,0));
                }
                short[][] samples=mixTracks(frame.optJSONArray("audioTracks"));
                ui.post(()->showFrame(frame,layout,samples));
            } catch(Exception e) {
                android.util.Log.e("Qilu","Local engine",e);
                ui.post(()->{painting=false; failure();});
            }
        });
    }
    // Compose the browser's timed slices on the serial engine queue. Loading
    // or decoding a sound must never delay a tap on the UI thread.
    private short[][] mixTracks(JSONArray changes) {
        if(changes==null)return null;
        short[][] tracks=new short[players.length][];
        for(int i=0;i<tracks.length;i++){
            JSONArray parts=changes.optJSONArray(i);
            if(parts!=null)tracks[i]=mix(parts);
        }
        return tracks;
    }
    private short[] mix(JSONArray parts) {
        try {
            short[] samples=new short[0];
            for(int i=0;i<parts.length();i++){
                JSONArray part=parts.getJSONArray(i);
                String key=part.getString(0);
                int at=part.getInt(1), trim=part.getInt(3);
                double gain=part.getDouble(2);
                short[] src=clips.get(key);
                if(src==null) {
                    try(InputStream in=getAssets().open(key+".wav");ByteArrayOutputStream bytes=new ByteArrayOutputStream()){
                        byte[] buf=new byte[8192];
                        for(int n;(n=in.read(buf))!=-1;)bytes.write(buf,0,n);
                        src=new short[(bytes.size()-44)/2];
                        ByteBuffer b=ByteBuffer.wrap(bytes.toByteArray(),44,bytes.size()-44);
                        b.order(ByteOrder.LITTLE_ENDIAN).asShortBuffer().get(src);
                        clips.put(key,src);
                    }
                }
                int count=src.length-trim;
                if(samples.length<at+count)samples=java.util.Arrays.copyOf(samples,at+count);
                for(int j=0;j<count;j++)samples[at+j]=(short)Math.max(-32768,Math.min(32767,samples[at+j]+Math.round(src[j]*gain)));
            }
            return samples;
        } catch(IOException|JSONException|RuntimeException e) {android.util.Log.w("Qilu","Mix",e);return null;}
    }

    private void showFrame(JSONObject frame,int layout,short[][] samples) {
        if(destroyed) return;
        if(frame.optBoolean("requestExit")) {finish();return;}
        if(layout!=board.revision) return;
        schedulePoll(frame.optBoolean("online"));
        JSONObject display=frame.optJSONObject("display");
        if(display!=null) fps=display.optInt("fps",60);
        boolean render=frame.optBoolean("repaintOnly");
        if(render)painting=false;
        board.removeCallbacks(drawNext);
        int wait=frame.optInt("redraw");
        if(!sleeping&&!painting&&wait>0) {
            long delay=wait>16 ? wait : 0;
            if(fps>0) delay=Math.max(delay,lastAnimation+1000/fps-1-SystemClock.uptimeMillis());
            board.postOnAnimationDelayed(drawNext,delay);
        }
        if(render||sleeping)return;
        if(frame.optBoolean("haptic") && SystemClock.uptimeMillis()-lastHaptic>=36) {
            lastHaptic=SystemClock.uptimeMillis();
            board.performHapticFeedback(android.view.HapticFeedbackConstants.CLOCK_TICK);
        }
        String next=frame.optString("turn");
        int ms=frame.optInt("after");
        if(!turn.equals(next)||ms==0) {ui.removeCallbacks(tick); ticking=false;}
        turn=next;
        if(ms>0 && !ticking) {ticking=true; ui.postDelayed(tick,ms);}
        musicGain=(float)frame.optDouble("musicGain",1);
        String song=frame.optString("music");
        if(frame.optBoolean("stopAudio")){silence();return;}
        try {
            if(!currentSong.equals(song)){
                stopMusic();
                if(!song.isEmpty())try(AssetFileDescriptor fd=getAssets().openFd(song+".mp3")){
                    music=new MediaPlayer();
                    music.setDataSource(fd.getFileDescriptor(),fd.getStartOffset(),fd.getLength());
                    music.setLooping(true); volume(.16f);
                    music.setOnPreparedListener(p->{if(p==music&&!sleeping)p.start();});
                    music.prepareAsync();
                    currentSong=song;
                }
            }
            if(samples!=null)playTracks(samples);
        } catch(IOException|RuntimeException e){android.util.Log.w("Qilu","Audio",e);}
    }
    private void releaseTrack(int i){
        if(players[i]!=null)players[i].release();
        players[i]=null;
        playingUntil[i]=0;
    }
    private void playTracks(short[][] changes){
        long until=0;
        for(int i=0;i<changes.length;i++){
            short[] pcm=changes[i];
            if(pcm!=null){
                releaseTrack(i);
                if(pcm.length==0)continue;
                try {
                    players[i]=new AudioTrack.Builder()
                        .setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_GAME).build())
                        .setAudioFormat(new AudioFormat.Builder().setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                            .setSampleRate(24000).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build())
                        .setBufferSizeInBytes(pcm.length*2).setTransferMode(AudioTrack.MODE_STATIC).build();
                    if(players[i].write(pcm,0,pcm.length)!=pcm.length)throw new IllegalStateException("Short audio write");
                    players[i].play();
                    playingUntil[i]=SystemClock.uptimeMillis()+pcm.length/24;
                } catch(RuntimeException e) {
                    releaseTrack(i);
                    android.util.Log.w("Qilu","Audio track "+i,e);
                }
            }
            until=Math.max(until,playingUntil[i]);
        }
        ui.removeCallbacks(restoreMusic);
        if(until>SystemClock.uptimeMillis()){
            volume(.064f);
            ui.postAtTime(restoreMusic,until+90);
        }else volume(.16f);
    }
    private void volume(float v){if(music!=null)music.setVolume(v*musicGain,v*musicGain);}
    private void stopMusic(){
        ui.removeCallbacks(restoreMusic);
        if(music!=null){music.release();music=null;}
        currentSong="";
    }
    private void silence(){
        stopMusic();
        for(int i=0;i<players.length;i++)releaseTrack(i);
    }
    @Override protected void onPause() {
        sleeping=true;
        // A completed frame may still be waiting in the UI queue. It must
        // not play its voice or schedule its tick after a rapid resume.
        board.revision++;
        board.pointer=MotionEvent.INVALID_POINTER_ID;
        painting=false;
        schedulePoll(false);
        board.removeCallbacks(drawNext);
        ui.removeCallbacks(tick); ticking=false;
        silence();
        send("suspend",0,0);
        super.onPause();
    }
    @Override protected void onResume(){
        super.onResume();
        sleeping=false;
        if(board.ready)send("wake",0,0);
    }
    @Override public void onBackPressed(){send("key:escape",0,0);}
    @Override protected void onDestroy(){
        destroyed=true;
        schedulePoll(false);
        ui.removeCallbacks(tick);
        queue.execute(this::close);
        queue.shutdown();
        super.onDestroy();
    }

    private void failure() {
        if(!destroyed&&!isFinishing()){
            android.widget.Toast.makeText(this,"无法打开牌桌，请检查设备图形支持",android.widget.Toast.LENGTH_LONG).show();
            finish();
        }
    }

    // Called from Rust only on texture cache misses. Glyphs are white masks;
    // color, positioning, scaling, batches and animation all belong to wgpu.
    private ByteBuffer raster(String key,float size,float limit,boolean bold) {
        Bitmap image;
        if(size==0) {
            try(InputStream in=getAssets().open(key)) {
                BitmapFactory.Options options=new BitmapFactory.Options();
                options.inPreferredConfig=Bitmap.Config.ARGB_8888;
                image=BitmapFactory.decodeStream(in,null,options);
            } catch(IOException ex){android.util.Log.e("Qilu",key,ex);return null;}
        } else {
            Paint p=new Paint(Paint.ANTI_ALIAS_FLAG|Paint.SUBPIXEL_TEXT_FLAG);
            p.setTypeface(Typeface.SERIF);
            p.setTextSize(size);p.setFakeBoldText(bold);p.setColor(Color.WHITE);
            float length=p.measureText(key);
            if(length>limit)p.setTextSize(size*limit/length);
            int w=(int)Math.ceil(p.measureText(key))+6,h=(int)Math.ceil(p.descent()-p.ascent())+6;
            image=Bitmap.createBitmap(w,h,Bitmap.Config.ARGB_8888);
            p.setTextAlign(Paint.Align.CENTER);
            new Canvas(image).drawText(key,w*.5f,(h-p.ascent()-p.descent())*.5f,p);
        }
        if(image==null)return null;
        ByteBuffer buf=ByteBuffer.allocateDirect(8+image.getByteCount()).order(ByteOrder.LITTLE_ENDIAN);
        buf.putInt(image.getWidth()).putInt(image.getHeight());
        image.copyPixelsToBuffer(buf);
        image.recycle();
        return buf;
    }

    @Override public boolean onKeyDown(int key,KeyEvent e) {
        if(e.getRepeatCount()!=0) return super.onKeyDown(key,e);
        String cmd=null;
        if(key==KeyEvent.KEYCODE_ENTER)cmd="enter";
        else if(key==KeyEvent.KEYCODE_ESCAPE)cmd="escape";
        else if(key==KeyEvent.KEYCODE_DPAD_UP||key==KeyEvent.KEYCODE_DPAD_LEFT)cmd="prev";
        else if(key==KeyEvent.KEYCODE_DPAD_DOWN||key==KeyEvent.KEYCODE_DPAD_RIGHT)cmd="next";
        else if(Character.isLetterOrDigit(e.getUnicodeChar()))cmd=String.valueOf((char)e.getUnicodeChar()).toLowerCase(java.util.Locale.ROOT);
        if(cmd==null)return super.onKeyDown(key,e);
        send("key:"+cmd,0,0);return true;
    }
    private final class Board extends SurfaceView implements SurfaceHolder.Callback {
        int revision;
        private int pointer=MotionEvent.INVALID_POINTER_ID;
        boolean ready;
        Board() {
            super(Main.this);
            getHolder().addCallback(this);
        }
        @Override public void surfaceCreated(SurfaceHolder holder) {}
        @Override public void surfaceChanged(SurfaceHolder holder,int format,int w,int h) {
            pointer=MotionEvent.INVALID_POINTER_ID;
            boolean newlyCreated=!ready;
            Surface surface=holder.getSurface();
            revision++;
            painting=false;
            ready=true;
            queue.execute(()->{
                try{attach(surface,w,h);}
                catch(RuntimeException ex){android.util.Log.e("Qilu","GPU",ex);ui.post(Main.this::failure);}
            });
            send(newlyCreated&&!sleeping?"wake":"resize",0,0);
        }
        @Override public void surfaceDestroyed(SurfaceHolder holder){
            ready=false;
            revision++;
            removeCallbacks(drawNext);
            if(!destroyed)try{
                // SurfaceHolder guarantees validity only until this callback returns.
                queue.submit(()->attach(null,0,0)).get();
            }catch(Exception ex){android.util.Log.e("Qilu","Detach",ex);}
        }
        @Override protected void onLayout(boolean changed,int l,int t,int r,int b){
            super.onLayout(changed,l,t,r,b);
            if(ready && !changed)send("resize",0,0);
        }
        @Override public boolean onTouchEvent(MotionEvent e) {
            int action=e.getActionMasked(), left=getPaddingLeft(), top=getPaddingTop();
            if(action==MotionEvent.ACTION_DOWN) {
                pointer=e.getPointerId(0);
                send("down",e.getX()-left,e.getY()-top);
                return true;
            }
            // Pointer indices can change when a second finger touches the
            // screen. Only the finger which began this gesture can finish it.
            if(pointer==MotionEvent.INVALID_POINTER_ID)return true;
            int index=e.findPointerIndex(pointer);
            if(action==MotionEvent.ACTION_CANCEL || index<0) {
                pointer=MotionEvent.INVALID_POINTER_ID;
                send("cancel",0,0);
            } else if(action==MotionEvent.ACTION_MOVE) {
                // Copy on the UI thread before Android recycles the event.
                int count=e.getHistorySize();
                float[] history=count==0 ? null : new float[count*2];
                for(int i=0;i<count;i++){
                    history[i*2]=e.getHistoricalX(index,i)-left;
                    history[i*2+1]=e.getHistoricalY(index,i)-top;
                }
                send("drag",e.getX(index)-left,e.getY(index)-top,history);
            } else if((action==MotionEvent.ACTION_UP || action==MotionEvent.ACTION_POINTER_UP)
                    && e.getActionIndex()==index) {
                pointer=MotionEvent.INVALID_POINTER_ID;
                send("up",e.getX(index)-left,e.getY(index)-top);
            }
            return true;
        }
    }
}
