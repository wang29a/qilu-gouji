package com.qilugouji.touchtest;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.*;
import java.io.FileOutputStream;

// Private 840 x 1820 AVD, six decks. Dispatch through the real activity so
// the test includes Android pointer handling, JNI, QuickJS and persistence.
public final class Touch extends Instrumentation {
    private Activity game;
    private String mode;
    private int y;
    private long start;

    @Override public void onCreate(Bundle args) {
        mode=args.getString("mode");
        start();
    }
    @Override public void onStart() {
        Bundle result=new Bundle();
        try {
            Context context=getTargetContext();
            Intent launch=new Intent(Intent.ACTION_MAIN)
                .setClassName(context.getPackageName(),"com.qilugouji.offline.Main")
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            game=startActivitySync(launch);
            SystemClock.sleep(1700);
            sendKeyDownUpSync(KeyEvent.KEYCODE_ENTER);
            SystemClock.sleep(550);
            runOnMainSync(()->{
                ViewGroup content=game.findViewById(android.R.id.content);
                View table=content.getChildAt(0);
                // The AVD reserves 105 px with buttons and 44 px with
                // gestures. Stay near the middle of the exposed first row.
                int available=table.getHeight()-table.getPaddingBottom();
                y=available- (available<1750 ? 540 : 550);
            });
            result.putInt("y",y);
            if(y<1160 || y>1270)throw new AssertionError("Unexpected viewport");
            start=SystemClock.uptimeMillis();
            if(mode.equals("history")) {
                finger(MotionEvent.ACTION_DOWN,118);
                MotionEvent e=motion(MotionEvent.ACTION_MOVE,405);
                e.addBatch(SystemClock.uptimeMillis(),495,y+94,1,1,0);
                e.addBatch(SystemClock.uptimeMillis(),550,y+188,1,1,0);
                if(e.getHistorySize()!=2)throw new AssertionError("Missing samples");
                dispatch(e);
                e=motion(MotionEvent.ACTION_UP,550);
                e.offsetLocation(0,188);
                dispatch(e);
            } else if(mode.equals("two")) {
                finger(MotionEvent.ACTION_DOWN,48);
                finger(MotionEvent.ACTION_MOVE,241);
                finger(MotionEvent.ACTION_POINTER_DOWN | (1<<MotionEvent.ACTION_POINTER_INDEX_SHIFT),241,515);
                finger(MotionEvent.ACTION_POINTER_UP,241,515);
                // The primary pointer is gone. Moving the remaining finger
                // across the row must not extend the committed selection.
                remaining(MotionEvent.ACTION_MOVE,693);
                remaining(MotionEvent.ACTION_UP,693);
            } else if(mode.equals("cancel") || mode.equals("hold")) {
                finger(MotionEvent.ACTION_DOWN,48);
                finger(MotionEvent.ACTION_MOVE,241);
                finger(MotionEvent.ACTION_UP,241);
                finger(MotionEvent.ACTION_DOWN,515);
                if(mode.equals("cancel")) {
                    finger(MotionEvent.ACTION_MOVE,693);
                    finger(MotionEvent.ACTION_CANCEL,693);
                } else finger(MotionEvent.ACTION_MOVE,516);
            } else throw new AssertionError(mode);
            SystemClock.sleep(450);
            Bitmap shot=getUiAutomation().takeScreenshot();
            try(FileOutputStream out=context.openFileOutput("touch.png",Context.MODE_PRIVATE)) {
                shot.compress(Bitmap.CompressFormat.PNG,100,out);
            }
            if(mode.equals("hold")) {
                finger(MotionEvent.ACTION_UP,516);
                SystemClock.sleep(150);
            }
            runOnMainSync(()->game.moveTaskToBack(true));
            SystemClock.sleep(700);
            result.putString("gesture",mode);
            finish(Activity.RESULT_OK,result);
        } catch(Throwable e) {
            result.putString("error",e.toString());
            finish(Activity.RESULT_CANCELED,result);
        }
    }
    private void dispatch(MotionEvent e) {
        runOnMainSync(()->game.dispatchTouchEvent(e));
        e.recycle();
    }
    private MotionEvent motion(int action,int... xs) {
        return pointers(action,0,xs);
    }
    private void remaining(int action,int x) {
        dispatch(pointers(action,1,x));
    }
    private void finger(int action,int... xs) {
        dispatch(motion(action,xs));
    }
    private MotionEvent pointers(int action,int first,int... xs) {
        MotionEvent.PointerProperties[] ids=new MotionEvent.PointerProperties[xs.length];
        MotionEvent.PointerCoords[] coords=new MotionEvent.PointerCoords[xs.length];
        for(int i=0;i<xs.length;i++){
            ids[i]=new MotionEvent.PointerProperties();
            ids[i].id=first+i;
            ids[i].toolType=MotionEvent.TOOL_TYPE_FINGER;
            coords[i]=new MotionEvent.PointerCoords();
            coords[i].x=xs[i];
            coords[i].y=y;
            coords[i].pressure=1;
            coords[i].size=1;
        }
        return MotionEvent.obtain(start,SystemClock.uptimeMillis(),action,xs.length,ids,coords,
            0,0,1,1,0,0,InputDevice.SOURCE_TOUCHSCREEN,0);
    }
}
