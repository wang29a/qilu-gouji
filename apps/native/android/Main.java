package com.qilugouji.local;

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
import app.cash.quickjs.QuickJs;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.concurrent.Executors;
import java.util.concurrent.ExecutorService;

public final class Main extends Activity {
    public interface Game { String dispatch(String input); }
    private final ExecutorService queue=Executors.newSingleThreadExecutor();
    private final Handler ui=new Handler(Looper.getMainLooper());
    private QuickJs vm;
    private Game game;
    // Owned by the same serial worker as QuickJS, never accessed by the UI thread.
    private String previousFrame;
    private Board board;
    private AtomicFile storage;
    private AudioTrack player;
    private MediaPlayer music;
    private String currentSong="";
    private final Runnable restoreMusic=()->volume(.16f);
    private final HashMap<String,short[]> clips=new HashMap<>();
    private boolean ticking, destroyed;
    private boolean painting, sleeping;
    private final Runnable drawNext=()->{
        if(!sleeping&&!destroyed&&!painting&&board.getWidth()>0&&board.getHeight()>0) {
            painting=true;
            send("frame",0,0);
        }
    };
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

    private void send(String type, float x, float y) {
        int w=board.getWidth()-board.getPaddingLeft()-board.getPaddingRight();
        int h=board.getHeight()-board.getPaddingTop()-board.getPaddingBottom();
        if(w<=0 || h<=0 || destroyed) return;
        final int layout=board.revision;
        JSONArray edges=new JSONArray().put(board.getPaddingLeft()).put(board.getPaddingTop())
            .put(board.getPaddingRight()).put(board.getPaddingBottom());
        queue.execute(()->{
            try {
                String raw="";
                if(game==null) {
                    vm=QuickJs.create();
                    try (InputStream in=getAssets().open("game.js"); ByteArrayOutputStream out=new ByteArrayOutputStream()) {
                        byte[] buf=new byte[16384];
                        for(int n;(n=in.read(buf))!=-1;) out.write(buf,0,n);
                        vm.evaluate(out.toString("UTF-8"));
                    }
                    game=vm.get("Qilu",Game.class);
                    if(storage.getBaseFile().exists()) raw=new String(storage.readFully(), StandardCharsets.UTF_8);
                }
                JSONArray args=new JSONArray().put(type).put(w).put(h).put(x).put(y).put(raw).put(edges).put(SystemClock.uptimeMillis()).put(getResources().getDisplayMetrics().density);
                // Evaluate the entire drag path, even within one card. A move that
                // leaves the whole frame unchanged needs neither parsing nor a new
                // GPU submission. Always deliver lifecycle and timer callbacks.
                String response=game.dispatch(args.toString());
                boolean pointer=type.equals("drag")||type.equals("down")||type.equals("up");
                if(pointer && response.equals(previousFrame)) return;
                previousFrame=response;
                JSONObject frame=new JSONObject(response);
                if(frame.optBoolean("unchangedDrag"))return;
                if(frame.has("save")) {
                    FileOutputStream stream=null;
                    try {
                        stream=storage.startWrite();
                        stream.write(frame.getString("save").getBytes(StandardCharsets.UTF_8));
                        storage.finishWrite(stream);
                    } catch(IOException e) {
                        if(stream!=null) storage.failWrite(stream);
                        ui.post(()->send("saveError",0,0));
                    }
                }
                short[] samples=mix(frame.optJSONArray("mix"));
                ui.post(()->showFrame(frame,layout,samples));
            } catch(Exception e) {
                android.util.Log.e("Qilu","Local engine",e);
                ui.post(()->{painting=false;board.status="无法加载牌局，请重新打开应用"; board.invalidate();});
            }
        });
    }
    // Compose the browser's timed slices on the serial engine queue. Loading
    // or decoding a sound must never delay a tap on the UI thread.
    private short[] mix(JSONArray parts) {
        if(parts==null||parts.length()==0) return null;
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

    private void showFrame(JSONObject frame,int layout,short[] samples) {
        if(destroyed) return;
        if(layout==board.revision) {
            board.ops=frame.optJSONArray("ops");
            board.scale=(float)frame.optDouble("scale");
            board.status="";
            board.invalidate();
        }
        boolean render=frame.optBoolean("repaintOnly");
        if(render)painting=false;
        board.removeCallbacks(drawNext);
        int wait=frame.optInt("redraw");
        if(!sleeping&&!painting&&wait>0) {
            if(wait<=16) board.postOnAnimation(drawNext);
            else board.postOnAnimationDelayed(drawNext,wait);
        }
        if(render||sleeping)return;
        String next=frame.optString("turn");
        int ms=frame.optInt("after");
        if(!turn.equals(next)||ms==0) {ui.removeCallbacks(tick); ticking=false;}
        turn=next;
        if(ms>0 && !ticking) {ticking=true; ui.postDelayed(tick,ms);}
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
            if(samples!=null&&samples.length>0){
                if(player!=null)player.release();
                player=new AudioTrack.Builder()
                    .setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_GAME).build())
                    .setAudioFormat(new AudioFormat.Builder().setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                        .setSampleRate(24000).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build())
                    .setBufferSizeInBytes(samples.length*2).setTransferMode(AudioTrack.MODE_STATIC).build();
                player.write(samples,0,samples.length);
                player.play();
                volume(.064f);
                ui.removeCallbacks(restoreMusic);
                ui.postDelayed(restoreMusic,samples.length/24+90);
            }
        } catch(IOException|RuntimeException e){android.util.Log.w("Qilu","Audio",e);}
    }
    private void volume(float v){if(music!=null)music.setVolume(v,v);}
    private void stopMusic(){
        ui.removeCallbacks(restoreMusic);
        if(music!=null){music.release();music=null;}
        currentSong="";
    }
    private void silence(){
        stopMusic();
        if(player!=null){player.release();player=null;}
    }
    @Override protected void onPause() {
        sleeping=true;
        board.removeCallbacks(drawNext);
        ui.removeCallbacks(tick); ticking=false;
        silence();
        send("suspend",0,0);
        super.onPause();
    }
    @Override protected void onResume(){
        super.onResume();
        sleeping=false;
        if(board.loaded)send("wake",0,0);
    }
    @Override public void onBackPressed(){send("back",0,0);}
    @Override protected void onDestroy(){
        destroyed=true;
        ui.removeCallbacks(tick);
        queue.execute(()->{if(vm!=null) vm.close();});
        queue.shutdown();
        super.onDestroy();
    }

    private final class Board extends View {
        final Paint p=new Paint(Paint.ANTI_ALIAS_FLAG|Paint.FILTER_BITMAP_FLAG);
        final HashMap<String,Bitmap> images=new HashMap<>();
        String background="", previousBackground="", status="齐鲁够级  ·  正在摆桌";
        float scale=1;
        JSONArray ops;
        int revision;
        boolean loaded;
        final RectF rect=new RectF();
        Board() {
            super(Main.this);
            setBackgroundColor(0xff0b2b2b);
        }
        @Override protected void onLayout(boolean changed,int left,int top,int right,int bottom){
            super.onLayout(changed,left,top,right,bottom);
            // A rotation can finish before the worker returns the new layout.
            // In that interval, cover the entire new surface with the current scene.
            revision++;
            ops=null;
            send(loaded?"resize":"load",0,0);
            loaded=true;
        }
        @Override public boolean onTouchEvent(MotionEvent e) {
            String type;
            switch(e.getActionMasked()){
                case MotionEvent.ACTION_DOWN:type="down";break;
                case MotionEvent.ACTION_MOVE:type="drag";break;
                case MotionEvent.ACTION_UP:type="up";break;
                case MotionEvent.ACTION_CANCEL:send("cancel",0,0); return true;
                default:return true;
            }
            send(type,e.getX()-getPaddingLeft(),e.getY()-getPaddingTop());
            return true;
        }
        @Override protected void onDraw(Canvas canvas) {
            if(ops==null && status.isEmpty()) {
                Bitmap scene=images.get(background);
                if(scene!=null){
                    float w=getWidth(), h=getHeight();
                    float fit=Math.max(w/scene.getWidth(),h/scene.getHeight());
                    float x=(w-scene.getWidth()*fit)*.5f, y=(h-scene.getHeight()*fit)*.5f;
                    rect.set(x,y,w-x,h-y);
                    p.setAlpha(255);
                    canvas.drawBitmap(scene,null,rect,p);
                }
                return;
            }
            canvas.save();
            canvas.translate(getPaddingLeft(),getPaddingTop());
            if(!status.isEmpty()) {
                p.setColor(Color.WHITE); p.setTextSize(36); p.setTextAlign(Paint.Align.LEFT);
                canvas.drawText(status,30,65,p);
                canvas.restore(); return;
            }
            canvas.scale(scale,scale);
            try {
                for(int i=0;i<ops.length();i++) {
                    JSONArray a=ops.getJSONArray(i);
                    float x=(float)a.getDouble(1), y=(float)a.getDouble(2);
                    float w=(float)a.getDouble(3),h=(float)a.getDouble(4);
                    String value=a.getString(5);
                    rect.set(x,y,x+w,y+h);
                    switch(a.getInt(0)) {
                        case 0:
                            p.setColor(Color.parseColor("#"+value));
                            float radius=(float)a.getDouble(6);
                            canvas.drawRoundRect(rect,radius,radius,p); break;
                        case 1:
                            Bitmap img=images.get(value);
                            if(img==null) {
                                if(value.endsWith(".jpg")) {
                                    images.remove(previousBackground);previousBackground=background;background=value;
                                }
                                try(InputStream stream=getAssets().open(value)){img=BitmapFactory.decodeStream(stream);}
                                images.put(value,img);
                            }
                            p.setAlpha(Math.round((float)a.getDouble(6)*255));
                            float angle=(float)a.optDouble(7,0);
                            if(angle!=0) {
                                canvas.save();
                                canvas.rotate((float)Math.toDegrees(angle),rect.centerX(),rect.centerY());
                            }
                            canvas.drawBitmap(img,null,rect,p);
                            if(angle!=0)canvas.restore();
                            break;
                        case 2:
                            p.setTextAlign(Paint.Align.CENTER);
                            p.setTextSize(h);
                            p.setFakeBoldText(a.getInt(7)==1);
                            p.setColor(Color.parseColor("#"+a.getString(6)));
                            float length=p.measureText(value);
                            if(length>w) p.setTextSize(h*w/length);
                            canvas.drawText(value,x,y-(p.ascent()+p.descent())/2,p); break;
                    }
                }
            } catch(JSONException|IOException e){android.util.Log.e("Qilu","Drawing",e);}
            canvas.restore();
        }
    }
}
