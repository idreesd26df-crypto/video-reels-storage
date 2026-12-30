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
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.UUID;

/**
 * Downloads one shared video, in a small panel at the bottom of the screen. It opens the video's own page, in view, and takes the file that page
 * lists (assets/grab.js, the extension's own code). If the site asks something first (a puzzle, a sign-in), you answer it
 * here yourself; the app never does. YouTube's page lists no file, so its links are turned down.
 */
public class GrabActivity extends Activity {
  static final String EXTRA_LINK = "link";
  /** Only find out who made the video, and put them on the Competitors list. */
  static final String EXTRA_CREATOR = "creator";
  static final String YOUTUBE = "YouTube doesn't give out its video files, so this one can't be downloaded. You can still save it to your library.";
  static final String NO_LINK = "That isn't a link this app can download from. Share a video, or copy its link first.";
  /** Looks at the page this often, and says what may be wrong after so many looks. */
  private static final int LOOK_MS = 500, SLOW = 30, GIVE_UP = 600, REFUSED = 8;
  private final Handler ui = new Handler(Looper.getMainLooper());
  /** Known only to the app's own script: the page's other scripts can't hand over a file. */
  private final String token = UUID.randomUUID().toString();
  private String script, link, agent;
  private WebView web;
  private TextView line;
  private ProgressBar bar;
  private Button open, again, close, size;
  private VideoFileOut out;
  private volatile boolean closed, taken;
  private boolean started, ended, creator, isTall;
  private int looks, refused;

  @Override protected void onCreate(Bundle state) {
    super.onCreate(state);
    int pad = (int) (16 * getResources().getDisplayMetrics().density);
    LinearLayout box = new LinearLayout(this);
    box.setOrientation(LinearLayout.VERTICAL);
    box.setBackgroundResource(R.drawable.panel);
    creator = getIntent().getBooleanExtra(EXTRA_CREATOR, false);
    TextView title = new TextView(this);
    title.setText(creator ? "Add to Competitors" : "Download video");
    title.setTextSize(18);
    title.setTextColor(getColor(R.color.text));
    title.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
    title.setPadding(pad, pad, pad, 0);
    box.addView(title);
    line = new TextView(this);
    line.setTextSize(15);
    line.setTextColor(getColor(R.color.quiet));
    line.setPadding(pad, pad / 2, pad, pad / 2);
    line.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
    box.addView(line);
    bar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
    bar.setPadding(pad, 0, pad, 0);
    bar.setIndeterminate(true);
    box.addView(bar);
    LinearLayout buttons = new LinearLayout(this);
    buttons.setGravity(Gravity.END);
    buttons.setPadding(pad / 2, 0, pad / 2, 0);
    again = new Button(this, null, android.R.attr.borderlessButtonStyle);
    again.setText("Try again");
    again.setVisibility(View.GONE);
    again.setOnClickListener(new View.OnClickListener() { public void onClick(View v) { recreate(); } });
    buttons.addView(again);
    size = new Button(this, null, android.R.attr.borderlessButtonStyle);
    size.setText("Bigger");
    size.setVisibility(View.GONE);
    size.setOnClickListener(new View.OnClickListener() { public void onClick(View v) { tall(!isTall); } });
    buttons.addView(size);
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
    getWindow().setGravity(Gravity.BOTTOM);
    getWindow().setLayout(WindowManager.LayoutParams.MATCH_PARENT, WindowManager.LayoutParams.WRAP_CONTENT);
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL); // the rest of the screen stays the video app's
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

    Intent i = getIntent();
    String shared = i.getStringExtra(EXTRA_LINK);
    if (shared == null) { CharSequence t = i.getCharSequenceExtra(Intent.EXTRA_TEXT); shared = t == null ? "" : t.toString(); }
    link = VideoLink.find(shared);
    if (link == null) { end(VideoLink.youtube(shared) ? YOUTUBE : NO_LINK); return; }
    if (!creator && Build.VERSION.SDK_INT < 29 && checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
      line.setText("Allow storage, so the video can go to your gallery.");
      requestPermissions(new String[] { Manifest.permission.WRITE_EXTERNAL_STORAGE }, 1);
    } else begin();
  }

  @Override public void onRequestPermissionsResult(int code, String[] names, int[] answers) {
    if (answers.length > 0 && answers[0] == PackageManager.PERMISSION_GRANTED) begin();
    else end("Without storage access the video can't be kept on this phone.");
  }

  private void begin() {
    line.setText(creator ? "Looking who made this video…" : "Getting the video…");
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
    // Douyin's computer page often stays empty and RedNote's asks for a sign-in; their phone pages have the video (Douyin's with its mark on it)
    agent = link.matches("(?i)https?://([\\w-]+\\.)*(douyin|iesdouyin|xhslink|xiaohongshu|rednote)\\.com/.*") ? s.getUserAgentString() + " VideoLibrarySaver" : desktopSite(s.getUserAgentString());
    s.setUserAgentString(agent);
    CookieManager.getInstance().setAcceptCookie(true);
    web.addJavascriptInterface(new Page(), "VLApp");
    web.setWebViewClient(new WebViewClient() {
      // Only the known sites' own pages open here: no app links (oia. is RedNote's "open the app" page), no ads, no other sites
      @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { String u = r.getUrl().toString(); return r.isForMainFrame() && (!VideoLink.ownPage(u) || u.startsWith("https://oia.")); }
      @Override public void onPageStarted(WebView v, String url, Bitmap icon) {
        looks = 0; // (refused was set just before this: Android reports it first)
        if (!started || ended || taken) return;
        // The page went away under the download: begin again on the new one
        started = false;
        synchronized (GrabActivity.this) { if (out != null) { out.drop(); out = null; } }
        ui.removeCallbacks(look); ui.postDelayed(look, LOOK_MS);
      }
      @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
        int c = e.getErrorCode();
        if (r.isForMainFrame() && !taken && !started && (c == ERROR_HOST_LOOKUP || c == ERROR_CONNECT || c == ERROR_TIMEOUT || c == ERROR_IO)) failed("The site couldn't be reached. Check the connection, then try again.");
      }
      @Override public void onReceivedHttpError(WebView v, WebResourceRequest r, WebResourceResponse a) { if (r.isForMainFrame()) refused = a.getStatusCode(); }
    });
    ((LinearLayout) line.getParent()).addView(web);
    size.setVisibility(View.VISIBLE);
    tall(false);
    web.loadUrl(link);
    ui.postDelayed(look, LOOK_MS);
  }

  /** The page in the panel: a small view of it, or most of the screen when the site asks you something. */
  private void tall(boolean yes) {
    isTall = yes;
    if (web == null) return;
    web.setLayoutParams(new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, (int) (getResources().getDisplayMetrics().heightPixels * (yes ? 0.6f : 0.2f))));
    size.setText(yes ? "Smaller" : "Bigger");
  }

  /** The site's computer page ("Desktop site" in a browser): Instagram's phone page lists no file. The app adds its own name. */
  static String desktopSite(String agent) {
    java.util.regex.Matcher m = java.util.regex.Pattern.compile("Chrome/([0-9]+)").matcher(agent == null ? "" : agent);
    return "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/" + (m.find() ? m.group(1) : "120") + ".0.0.0 Safari/537.36 VideoLibrarySaver";
  }

  /** A refusal with nothing to answer on it (a puzzle or a sign-in has pictures, boxes or a frame). */
  private static final String BARE = "!!document.body&&document.body.innerText.trim().length<200&&!document.querySelector('iframe,form,input,canvas,img,svg')";

  private final Runnable look = new Runnable() {
    public void run() {
      if (started || ended || closed) return;
      if (++looks > GIVE_UP) { failed("The site didn't show the video."); return; }
      if (looks == SLOW) tall(true);
      if (looks == SLOW) line.setText("Still waiting for the video. If the site asks you something below (a puzzle or a sign-in), answer it; this then goes on by itself. If it says the video is gone, tap Cancel.");
      if (looks % REFUSED == 0 && refused >= 400) web.evaluateJavascript(BARE, new ValueCallback<String>() {
        public void onReceiveValue(String v) {
          if (!"true".equals(v) || ended || started || taken || closed) return;
          end(refused == 404 || refused == 410 ? "The site says this video isn't there any more." : "This site doesn't show its videos inside another app (" + refused + "), so this one can't be downloaded here. You can still save its link to your library.");
        }
      });
      int most = Saver.prefs(GrabActivity.this).getInt("quality", 0);
      String ask = "(window.__vlGrabNow||0)&&__vlGrabNow(window,'" + token + "'," + (most > 0 ? String.valueOf(most) : "null") + "," + creator + ")";
      web.evaluateJavascript(ask, new ValueCallback<String>() {
        public void onReceiveValue(String v) {
          if (started || ended || closed) return;
          if ("0".equals(v)) web.evaluateJavascript(script, null);
          if ("\"started\"".equals(v)) { started = true; line.setText(creator ? "Adding the creator…" : "Downloading…"); return; }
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
    /** Another site's page: the addresses its player has, best first ([{url, audio}]). Fetched by the app, as many sites don't let the page itself read them. */
    @JavascriptInterface public void take(String t, final String files, final String name, final String handle, final String page) {
      if (!token.equals(t) || taken || !VideoLink.ownPage(page)) return;
      taken = true;
      ui.post(new Runnable() { public void run() { if (web != null) { web.stopLoading(); web.onPause(); } } }); // the page is done: the line is for the file
      new Thread(new Runnable() { public void run() { fetch(files, name, handle, page); } }).start();
    }
    /** Who made the video, as its own page says. */
    @JavascriptInterface public void creator(String t, final String url, final String name) {
      if (!token.equals(t) || !creator) return;
      final Outbox.Result r = Saver.addCompetitor(GrabActivity.this, link, url, name == null || name.isEmpty() ? null : name);
      ui.post(new Runnable() { public void run() { end(r.message); } });
    }
    @JavascriptInterface public void fail(String t, final String why) {
      if (token.equals(t)) ui.post(new Runnable() { public void run() { failed(why); } });
    }
    private void stop(final Exception e) {
      if (out != null) { out.drop(); out = null; }
      final String why = e.getMessage() == null ? "Is the phone's storage full?" : e.getMessage();
      ui.post(new Runnable() { public void run() { failed("The video couldn't be saved. " + why); } });
    }
  }

  private void fetch(String files, String name, String handle, String page) {
    java.io.File f = null;
    String why = "The site gave no file.";
    try {
      org.json.JSONArray list = new org.json.JSONArray(files);
      SiteFile.Progress p = new SiteFile.Progress() {
        public void at(final int percent) { ui.post(new Runnable() { public void run() { if (!ended) { bar.setIndeterminate(false); bar.setProgress(percent); line.setText("Downloading… " + percent + "%"); } } }); }
        public boolean stopped() { return closed; }
      };
      for (int i = 0; i < list.length() && i < 4 && f == null && !closed; i++) {
        org.json.JSONObject o = list.getJSONObject(i);
        try { f = new SiteFile(page, agent, p).get(this, o.getString("url"), o.isNull("audio") ? null : o.getString("audio")); }
        catch (IOException e) { why = e.getMessage() == null || e.getMessage().contains("://") || !e.getMessage().contains(" ") ? "The site couldn't be reached. Try again." : e.getMessage(); }
      }
      if (f == null) throw new IOException(why);
      VideoFileOut o = new VideoFileOut(this, name, handle);
      try {
        InputStream in = new java.io.FileInputStream(f);
        try { byte[] b = new byte[65536]; for (int n; (n = in.read(b)) > 0; ) o.write(n == b.length ? b : java.util.Arrays.copyOf(b, n)); } finally { in.close(); }
        final Uri at = o.finish();
        final String place = o.place;
        o = null;
        ui.post(new Runnable() { public void run() { saved(at, place); } });
      } finally { if (o != null) o.drop(); }
    } catch (Exception e) {
      final String say = "The video couldn't be downloaded. " + (e.getMessage() == null ? "Try again." : e.getMessage());
      ui.post(new Runnable() { public void run() { if (!closed) failed(say); } });
    } finally { if (f != null) f.delete(); }
  }

  private void saved(final Uri at, String place) {
    if (closed || ended) return;
    end("Saved to your gallery (" + place + ").");
    if (at == null) return;
    open.setVisibility(View.VISIBLE);
    showPicture(at);
    open.setOnClickListener(new View.OnClickListener() {
      public void onClick(View v) {
        try { startActivity(new Intent(Intent.ACTION_VIEW).setDataAndType(at, "video/mp4").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)); }
        catch (Exception e) { line.setText("No app on this phone can open the video."); }
      }
    });
  }

  /** The saved video's own picture, where the page was. */
  private void showPicture(final Uri at) {
    if (Build.VERSION.SDK_INT < 29) return;
    new Thread(new Runnable() {
      public void run() {
        try {
          final Bitmap b = getContentResolver().loadThumbnail(at, new android.util.Size(720, 1280), null);
          ui.post(new Runnable() {
            public void run() {
              if (closed) return;
              int pad = (int) (16 * getResources().getDisplayMetrics().density);
              ImageView p = new ImageView(GrabActivity.this);
              p.setImageBitmap(b);
              p.setPadding(pad, pad / 2, pad, pad);
              p.setContentDescription("Open video");
              p.setOnClickListener(new View.OnClickListener() { public void onClick(View v) { open.performClick(); } });
              ((LinearLayout) line.getParent()).addView(p, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, (int) (getResources().getDisplayMetrics().heightPixels * 0.2f)));
            }
          });
        } catch (Exception e) { /* the words are enough */ }
      }
    }).start();
  }

  private void failed(String message) { if (ended) return; end(message); again.setVisibility(View.VISIBLE); }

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
    size.setVisibility(View.GONE);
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
