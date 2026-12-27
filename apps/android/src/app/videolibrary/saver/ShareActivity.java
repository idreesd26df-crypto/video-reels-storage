package app.videolibrary.saver;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import android.widget.Toast;

/** Receives a shared link from TikTok, Instagram, YouTube or any app and saves it without showing a screen. */
public class ShareActivity extends Activity {
  @Override protected void onCreate(Bundle state) {
    super.onCreate(state);
    Intent i = getIntent();
    StringBuilder sb = new StringBuilder();
    CharSequence text = i.getCharSequenceExtra(Intent.EXTRA_TEXT);
    String subject = i.getStringExtra(Intent.EXTRA_SUBJECT);
    if (text != null) sb.append(text);
    if (subject != null) sb.append(' ').append(subject);
    final String shared = sb.toString();
    final Activity self = this;
    Toast.makeText(this, "Saving…", Toast.LENGTH_SHORT).show();
    new Thread(new Runnable() {
      public void run() {
        final String answer = Saver.save(self, shared, "android");
        runOnUiThread(new Runnable() { public void run() { Toast.makeText(getApplicationContext(), answer, Toast.LENGTH_LONG).show(); finish(); } });
      }
    }).start();
  }
}
