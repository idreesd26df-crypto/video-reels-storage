package app.videolibrary.saver;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.UUID;

/**
 * Downloads one shared TikTok or Instagram video. It opens the video's own page, in view, and takes the file that page
 * lists (assets/grab.js, the extension's own code). If the site asks something first (a puzzle, a sign-in), you answer it
 * here yourself; the app never does. YouTube's page lists no file, so its links are turned down.
 */
public class GrabActivity extends Activity {
  static final String EXTRA_LINK = "link";
  static final String YOUTUBE = "YouTube doesn't give out its video files, so this one can't be downloaded. You can still save it to your library.";
  static final String NO_LINK = "That isn't a TikTok or Instagram video link. Share a video, or copy its link first.";
  /** Looks at the page this often, and says what may be wrong after so many looks. */
  private static final int LOOK_MS = 1000, SLOW = 15, GIVE_UP = 300;
  private final Handler ui = new Handler(Looper.getMainLooper());
  /** Known only to the app's own script: the page's other scripts can't hand over a file. */
  private final String token = UUID.randomUUID().toString();
  private String script, link;
  private WebView web;
  private TextView line;
  private ProgressBar bar;
  private Button open, close;
  private VideoFileOut out;
  private boolean started, ended, closed;
  private int looks;

  @Override protected void onCreate(Bundle state) {
    super.onCreate(state);
    int pad = (int) (16 * getResources().getDisplayMetrics().density);
    LinearLayout box = new LinearLayout(this);
    box.setOrientation(LinearLayout.VERTICAL);
    line = new TextView(this);
    line.setTextSize(16);
    line.setPadding(pad, pad, pad, pad / 2);
    line.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
    box.addView(line);
    bar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
    bar.setPadding(pad, 0, pad, 0);
    bar.setIndeterminate(true);
    box.addView(bar);
    LinearLayout buttons = new LinearLayout(this);
    buttons.setGravity(Gravity.END);
    buttons.setPadding(pad, 0, pad, 0);
    open = new Button(this, null, android.R.attr.borderlessButtonStyle);
    open.setText("Open video");
    open.setVisibility(View.GONE);
    buttons.addView(open);
    close = new Button(this, null, android.R.attr.borderlessButtonStyle);
    close.setText("Cancel");
    close.setOnClickListener(new View.OnClickListener() { public void onClick(View v) { finish(); } });
    buttons.addView(close);
    box.addView(buttons);
    setContentView(box);
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

    Intent i = getIntent();
    String shared = i.getStringExtra(EXTRA_LINK);
    if (shared == null) { CharSequence t = i.getCharSequenceExtra(Intent.EXTRA_TEXT); shared = t == null ? "" : t.toString(); }
    link = VideoLink.find(shared);
    if (link == null) { end(VideoLink.youtube(shared) ? YOUTUBE : NO_LINK); return; }
    if (Build.VERSION.SDK_INT < 29 && checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
      line.setText("Allow storage, so the video can go to your gallery.");
      requestPermissions(new String[] { Manifest.permission.WRITE_EXTERNAL_STORAGE }, 1);
    } else begin();
  }

  @Override public void onRequestPermissionsResult(int code, String[] names, int[] answers) {
    if (answers.length > 0 && answers[0] == PackageManager.PERMISSION_GRANTED) begin();
    else end("Without storage access the video can't be kept on this phone.");
  }

  private void begin() {
    line.setText("Getting the video…");
    try { script = asset(); web = new WebView(this); }
    catch (Exception e) { end("This phone's web view isn't available. Update \"Android System WebView\" in the Play Store."); return; }
    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setAllowFileAccess(false);
    s.setAllowContentAccess(false);
    s.setUseWideViewPort(true);
    s.setLoadWithOverviewMode(true);
    s.setBuiltInZoomControls(true);
    s.setDisplayZoomControls(false);
    s.setUserAgentString(desktopSite(s.getUserAgentString()));
    CookieManager.getInstance().setAcceptCookie(true);
    web.addJavascriptInterface(new Page(), "VLApp");
    web.setWebViewClient(new WebViewClient() {
      // Only the two sites' own pages open here: no app links, no ads, no other sites
      @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return r.isForMainFrame() && !VideoLink.ownPage(r.getUrl().toString()); }
      @Override public void onPageStarted(WebView v, String url, Bitmap icon) {
        looks = 0;
        if (!started || ended) return;
        // The page went away under the download: begin again on the new one
        started = false;
        synchronized (GrabActivity.this) { if (out != null) { out.drop(); out = null; } }
        ui.removeCallbacks(look); ui.postDelayed(look, LOOK_MS);
      }
    });
    ((LinearLayout) line.getParent()).addView(web, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1));
    web.loadUrl(link);
    ui.postDelayed(look, LOOK_MS);
  }

  /** The site's computer page ("Desktop site" in a browser): Instagram's phone page lists no file. The app adds its own name. */
  static String desktopSite(String agent) {
    java.util.regex.Matcher m = java.util.regex.Pattern.compile("Chrome/([0-9]+)").matcher(agent == null ? "" : agent);
    return "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/" + (m.find() ? m.group(1) : "120") + ".0.0.0 Safari/537.36 VideoLibrarySaver";
  }

  private final Runnable look = new Runnable() {
    public void run() {
      if (started || ended || closed) return;
      if (++looks > GIVE_UP) { end("The site didn't show the video. Try again later."); return; }
      if (looks == SLOW) line.setText("Still waiting for the video. If the site asks you something below (a puzzle or a sign-in), answer it; the download then starts by itself.");
      int most = Saver.prefs(GrabActivity.this).getInt("quality", 0);
      String ask = "(window.__vlGrabNow||0)&&__vlGrabNow(window,'" + token + "'," + (most > 0 ? String.valueOf(most) : "null") + ")";
      web.evaluateJavascript(ask, new ValueCallback<String>() {
        public void onReceiveValue(String v) {
          if (started || ended || closed) return;
          if ("0".equals(v)) web.evaluateJavascript(script, null);
          if ("\"started\"".equals(v)) { started = true; line.setText("Downloading…"); return; }
          ui.postDelayed(look, LOOK_MS);
        }
      });
    }
  };

  /** What the script in the page may call (on a background thread). */
  private final class Page {
    @JavascriptInterface public void progress(String t, final int percent) {
      if (!token.equals(t)) return;
      ui.post(new Runnable() { public void run() { if (!ended) { bar.setIndeterminate(false); bar.setProgress(percent); line.setText("Downloading… " + Math.max(0, Math.min(100, percent)) + "%"); } } });
    }
    @JavascriptInterface public void begin(String t, String name, String handle, int quality) {
      if (!token.equals(t)) return;
      synchronized (GrabActivity.this) {
        if (closed || out != null) return;
        try { out = new VideoFileOut(GrabActivity.this, name, handle); } catch (Exception e) { stop(e); }
      }
    }
    @JavascriptInterface public void piece(String t, String base64) {
      if (!token.equals(t)) return;
      synchronized (GrabActivity.this) {
        if (out == null) return;
        try { out.write(Base64.decode(base64, Base64.NO_WRAP)); } catch (Exception e) { stop(e); }
      }
    }
    @JavascriptInterface public void done(String t) {
      if (!token.equals(t)) return;
      synchronized (GrabActivity.this) {
        if (out == null) return;
        try {
          final Uri at = out.finish();
          final String place = out.place;
          out = null;
          ui.post(new Runnable() { public void run() { saved(at, place); } });
        } catch (Exception e) { stop(e); }
      }
    }
    @JavascriptInterface public void fail(String t, final String why) {
      if (token.equals(t)) ui.post(new Runnable() { public void run() { end(why); } });
    }
    private void stop(final Exception e) {
      if (out != null) { out.drop(); out = null; }
      final String why = e.getMessage() == null ? "Is the phone's storage full?" : e.getMessage();
      ui.post(new Runnable() { public void run() { end("The video couldn't be saved. " + why); } });
    }
  }

  private void saved(final Uri at, String place) {
    if (closed || ended) return;
    end("Saved to your gallery (" + place + ").");
    if (at == null) return;
    open.setVisibility(View.VISIBLE);
    open.setOnClickListener(new View.OnClickListener() {
      public void onClick(View v) {
        try { startActivity(new Intent(Intent.ACTION_VIEW).setDataAndType(at, "video/mp4").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)); }
        catch (Exception e) { line.setText("No app on this phone can open the video."); }
      }
    });
  }

  /** The last word: how it went, the page closed, and Done. */
  private void end(String message) {
    if (ended) return;
    ended = true;
    ui.removeCallbacks(look);
    line.setText(message);
    bar.setVisibility(View.GONE);
    close.setText("Done");
    getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    dropPage();
  }

  private void dropPage() {
    if (web == null) return;
    ((LinearLayout) line.getParent()).removeView(web);
    web.destroy();
    web = null;
  }

  private String asset() throws IOException {
    InputStream in = getAssets().open("grab.js");
    try {
      ByteArrayOutputStream b = new ByteArrayOutputStream();
      byte[] buf = new byte[16384];
      for (int n; (n = in.read(buf)) > 0; ) b.write(buf, 0, n);
      return b.toString("UTF-8");
    } finally { in.close(); }
  }

  @Override protected void onDestroy() {
    synchronized (this) { closed = true; if (out != null) { out.drop(); out = null; } }
    ui.removeCallbacksAndMessages(null);
    dropPage();
    super.onDestroy();
  }
}
