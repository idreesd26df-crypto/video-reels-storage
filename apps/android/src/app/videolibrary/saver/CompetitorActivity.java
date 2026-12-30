package app.videolibrary.saver;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import android.widget.Toast;

/** "Add to Competitors" in the Share menu, on the share card and in the floating menu: puts the creator of a shared video or profile on the Competitors list. */
public class CompetitorActivity extends Activity {
  static final String EXTRA_LINK = "link";

  @Override protected void onCreate(Bundle state) {
    super.onCreate(state);
    if (state != null) { finish(); return; } // the first one is still at it; this one would stay, unseen, over the other app
    String given = getIntent().getStringExtra(EXTRA_LINK);
    CharSequence shared = getIntent().getCharSequenceExtra(Intent.EXTRA_TEXT);
    final String text = given != null ? given : shared == null ? "" : shared.toString();
    Toast.makeText(this, "Adding the creator…", Toast.LENGTH_SHORT).show();
    new Thread(new Runnable() {
      public void run() {
        final Outbox.Result r = Saver.addCompetitor(CompetitorActivity.this, text, null, null);
        runOnUiThread(new Runnable() { public void run() { answered(text, r); } });
      }
    }).start();
  }

  private void answered(String text, Outbox.Result r) {
    // The link has only the video in it (Instagram): its own page, opened in view, names the creator
    if (r.status == 422 && VideoLink.find(text) != null) startActivity(new Intent(this, GrabActivity.class).putExtra(GrabActivity.EXTRA_LINK, text).putExtra(GrabActivity.EXTRA_CREATOR, true));
    else Toast.makeText(getApplicationContext(), r.message, Toast.LENGTH_LONG).show();
    finish();
  }
}
