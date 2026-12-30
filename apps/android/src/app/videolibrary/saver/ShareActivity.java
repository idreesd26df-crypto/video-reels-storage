package app.videolibrary.saver;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.DialogInterface;
import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.InputType;
import android.view.ContextThemeWrapper;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.Toast;

/**
 * Receives a shared link from any app and saves it at once. A small card says how it went
 * and offers "Add note" for a few seconds; it closes by itself if left alone, so sharing stays one tap.
 */
public class ShareActivity extends Activity {
  /** How long the confirmation stays when nobody touches it. */
  static final int AUTO_CLOSE_MS = 4500, WAITING_CLOSE_MS = 10000;
  private final Handler ui = new Handler(Looper.getMainLooper());
  private AlertDialog card;
  private boolean touched;

  @Override protected void onCreate(Bundle state) {
    super.onCreate(state);
    Intent i = getIntent();
    StringBuilder sb = new StringBuilder();
    CharSequence text = i.getCharSequenceExtra(Intent.EXTRA_TEXT);
    String subject = i.getStringExtra(Intent.EXTRA_SUBJECT);
    if (text != null) sb.append(text);
    if (subject != null) sb.append(' ').append(subject);
    final String shared = sb.toString();
    final Button competitor = new Button(new ContextThemeWrapper(this, R.style.Card), null, android.R.attr.borderlessButtonStyle);
    competitor.setText("Add creator to Competitors");
    competitor.setVisibility(Saver.configured(this) && Saver.hasVideoLink(shared) ? android.view.View.VISIBLE : android.view.View.GONE);
    competitor.setOnClickListener(new android.view.View.OnClickListener() {
      public void onClick(android.view.View v) { startActivity(new Intent(ShareActivity.this, CompetitorActivity.class).putExtra(CompetitorActivity.EXTRA_LINK, shared)); close(); }
    });
    card = new AlertDialog.Builder(this, R.style.Card).setTitle("Video Library").setMessage("Saving…").setView(competitor)
        .setPositiveButton("Done", null).setNeutralButton("Add note", null).setNegativeButton("Download", null)
        .setOnCancelListener(new DialogInterface.OnCancelListener() { public void onCancel(DialogInterface d) { finish(); } }).create();
    card.setCanceledOnTouchOutside(true);
    card.show();
    card.getButton(AlertDialog.BUTTON_NEUTRAL).setEnabled(false);
    card.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(new android.view.View.OnClickListener() { public void onClick(android.view.View v) { close(); } });
    Button download = card.getButton(AlertDialog.BUTTON_NEGATIVE);
    if (VideoLink.find(shared) == null) download.setVisibility(android.view.View.GONE); // YouTube lists no file to download
    download.setOnClickListener(new android.view.View.OnClickListener() {
      public void onClick(android.view.View v) { startActivity(new Intent(ShareActivity.this, GrabActivity.class).putExtra(GrabActivity.EXTRA_LINK, shared)); close(); }
    });
    new Thread(new Runnable() {
      public void run() {
        final Saver.Outcome r = Saver.saveWithOutcome(ShareActivity.this, shared, "android");
        ui.post(new Runnable() { public void run() { showOutcome(shared, r); } });
      }
    }).start();
  }

  private void showOutcome(final String shared, Saver.Outcome r) {
    if (isFinishing() || card == null) return;
    card.setTitle(Recent.label(r.status));
    card.setMessage(r.message);
    Button note = card.getButton(AlertDialog.BUTTON_NEUTRAL);
    if (!Saver.configured(this)) {
      card.setTitle("Connect this phone first");
      card.setMessage("To save to your library, press Connect this phone in the app, once. Download works without it.");
      note.setText("Connect");
      note.setEnabled(true);
      note.setOnClickListener(new android.view.View.OnClickListener() { public void onClick(android.view.View v) { startActivity(new Intent(ShareActivity.this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); close(); } });
      return;
    }
    note.setEnabled(r.inLibrary());
    if (!r.inLibrary()) note.setVisibility(android.view.View.GONE);
    note.setOnClickListener(new android.view.View.OnClickListener() { public void onClick(android.view.View v) { touched = true; askNote(shared); } });
    if (Recent.REFUSED.equals(r.status)) return; // you still choose: add the creator, or Done
    ui.postDelayed(new Runnable() { public void run() { if (!touched) close(); } }, r.inLibrary() ? AUTO_CLOSE_MS : WAITING_CLOSE_MS);
  }

  /** A note box in the same card: Save sends it with the link, so the library puts it on the video. */
  private void askNote(final String shared) {
    if (card != null) card.dismiss();
    final EditText field = new EditText(new ContextThemeWrapper(this, R.style.Card));
    field.setHint("What to copy, which product fits");
    field.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES);
    field.setMinLines(2);
    int pad = (int) (20 * getResources().getDisplayMetrics().density);
    FrameLayout box = new FrameLayout(this);
    box.setPadding(pad, pad / 2, pad, 0);
    box.addView(field);
    final AlertDialog d = new AlertDialog.Builder(this, R.style.Card).setTitle("Add a note").setView(box)
        .setPositiveButton("Save note", null).setNegativeButton("Cancel", null)
        .setOnCancelListener(new DialogInterface.OnCancelListener() { public void onCancel(DialogInterface x) { finish(); } }).create();
    d.show();
    field.requestFocus();
    d.getButton(AlertDialog.BUTTON_NEGATIVE).setOnClickListener(new android.view.View.OnClickListener() { public void onClick(android.view.View v) { d.dismiss(); finish(); } });
    d.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(new android.view.View.OnClickListener() {
      public void onClick(android.view.View v) {
        final String note = field.getText().toString();
        if (note.trim().isEmpty()) { field.setError("Type a note first"); return; }
        v.setEnabled(false);
        new Thread(new Runnable() {
          public void run() {
            final String problem = Saver.addNote(ShareActivity.this, shared, note);
            ui.post(new Runnable() {
              public void run() {
                Toast.makeText(getApplicationContext(), problem == null ? "Note added" : "Couldn't add the note: " + problem, Toast.LENGTH_LONG).show();
                d.dismiss(); finish();
              }
            });
          }
        }).start();
      }
    });
  }

  private void close() {
    if (card != null && card.isShowing()) card.dismiss();
    finish();
  }

  @Override protected void onDestroy() { ui.removeCallbacksAndMessages(null); if (card != null) card.dismiss(); super.onDestroy(); }
}
