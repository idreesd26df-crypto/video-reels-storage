package app.videolibrary.saver;

import static org.junit.Assert.*;
import static org.robolectric.Shadows.shadowOf;

import android.accessibilityservice.GestureDescription;
import android.app.AlertDialog;
import android.app.Application;
import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Path;
import android.graphics.RectF;
import android.net.Uri;
import android.os.Looper;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.view.accessibility.AccessibilityEvent;
import android.webkit.WebView;
import android.widget.Button;
import android.widget.EditText;
import android.widget.TextView;
import com.sun.net.httpserver.*;
import java.io.*;
import java.net.InetSocketAddress;
import java.security.KeyStore;
import java.security.cert.X509Certificate;
import java.util.*;
import javax.net.ssl.*;
import org.json.JSONObject;
import org.junit.*;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.android.controller.ActivityController;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.GraphicsMode;
import org.robolectric.shadows.ShadowAccessibilityService;
import org.robolectric.shadows.ShadowDialog;
import org.robolectric.shadows.ShadowWindowManagerImpl;
import org.robolectric.shadows.ShadowToast;

/** The app's own screens on Android 14, against a made-up save address on this computer. */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 34, qualifiers = "w390dp-h844dp-xhdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
public class DeviceTest {
  static final String KEY = "vlk_" + "0123456789abcdef".repeat(3);
  static final String LINK = "Made-up video https://www.tiktok.com/@made.up.kitchen/video/7400000000000000001";
  HttpsServer server;
  final List<JSONObject> got = Collections.synchronizedList(new ArrayList<JSONObject>());
  Application app;

  @Before public void start() throws Exception {
    app = RuntimeEnvironment.getApplication();
    KeyStore ks = KeyStore.getInstance("PKCS12");
    try (InputStream in = new FileInputStream(System.getProperty("tls"))) { ks.load(in, "madeup".toCharArray()); }
    KeyManagerFactory k = KeyManagerFactory.getInstance("SunX509"); k.init(ks, "madeup".toCharArray());
    SSLContext tls = SSLContext.getInstance("TLS"); tls.init(k.getKeyManagers(), null, null);
    server = HttpsServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    server.setHttpsConfigurator(new HttpsConfigurator(tls));
    server.createContext("/", x -> {
      String body = new String(x.getRequestBody().readAllBytes(), "UTF-8"), say; int[] status = { 200 };
      try { JSONObject j = new JSONObject(body); got.add(j); boolean byPage = j.optBoolean("competitor") && j.optString("text").contains("instagram.com") && !j.has("creator_url"); status[0] = byPage ? 422 : 200;
        say = byPage ? "This link doesn't say who made the video." : j.optBoolean("competitor") ? "@made.up is now in Competitors in Made Up" : j.optBoolean("whoami") ? "Connected as Alex Demo (a•••@example.com) · saves go to Made Up" : "Saved to the Inbox in Made Up"; } catch (Exception e) { throw new IOException(e); }
      byte[] b = say.getBytes("UTF-8"); x.sendResponseHeaders(status[0], b.length); x.getResponseBody().write(b); x.close();
    });
    server.start();
    SSLContext any = SSLContext.getInstance("TLS");
    any.init(null, new TrustManager[] { new X509TrustManager() { public void checkClientTrusted(X509Certificate[] c, String s) {} public void checkServerTrusted(X509Certificate[] c, String s) {} public X509Certificate[] getAcceptedIssuers() { return new X509Certificate[0]; } } }, null);
    HttpsURLConnection.setDefaultSSLSocketFactory(any.getSocketFactory());
    HttpsURLConnection.setDefaultHostnameVerifier((h, s) -> true);
    connect(server.getAddress().getPort());
  }
  @After public void stop() { server.stop(0); }

  void connect(int port) { Saver.prefs(app).edit().putString("address", "https://127.0.0.1:" + port + "/functions/v1/quick-save").putString("key", KEY).commit(); }
  ActivityController<ShareActivity> share(String text) { return Robolectric.buildActivity(ShareActivity.class, new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text)).setup(); }
  interface Yes { boolean ok() throws Exception; }
  /** The app works on background threads: runs the screen's queue until something is so (10 s at most). */
  static void until(String what, Yes y) throws Exception {
    for (int i = 0; i < 200; i++) { shadowOf(Looper.getMainLooper()).idle(); if (y.ok()) return; Thread.sleep(50); }
    fail("never happened: " + what);
  }
  static String text(View v) {
    StringBuilder b = new StringBuilder();
    if (v instanceof TextView && v.getVisibility() == View.VISIBLE) b.append(((TextView) v).getText()).append('\n');
    if (v instanceof ViewGroup) for (int i = 0; i < ((ViewGroup) v).getChildCount(); i++) b.append(text(((ViewGroup) v).getChildAt(i)));
    return b.toString();
  }
  static String card() { return text(ShadowDialog.getLatestDialog().getWindow().getDecorView()); }
  static <T extends View> T find(View v, Class<T> type, String label) {
    if (type.isInstance(v) && (label == null || label.contentEquals(((TextView) v).getText()))) return type.cast(v);
    if (v instanceof ViewGroup) for (int i = 0; i < ((ViewGroup) v).getChildCount(); i++) { T t = find(((ViewGroup) v).getChildAt(i), type, label); if (t != null) return t; }
    return null;
  }
  static void shot(View v, String name) throws Exception {
    v.measure(View.MeasureSpec.makeMeasureSpec(780, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(1688, View.MeasureSpec.EXACTLY)); v.layout(0, 0, 780, 1688);
    Bitmap b = Bitmap.createBitmap(780, 1688, Bitmap.Config.ARGB_8888); v.draw(new Canvas(b));
    try (OutputStream o = new FileOutputStream(System.getProperty("shots") + "/" + name + ".png")) { b.compress(Bitmap.CompressFormat.PNG, 100, o); }
  }

  @Test public void sharingSavesAndTakesANote() throws Exception {
    ActivityController<ShareActivity> c = share(LINK);
    until("the card says Saved", () -> card().contains("Saved to the Inbox in Made Up"));
    assertEquals("android", got.get(0).getString("saved_via"));
    ((AlertDialog) ShadowDialog.getLatestDialog()).getButton(AlertDialog.BUTTON_NEUTRAL).performClick();
    until("the note box", () -> card().contains("Add a note"));
    AlertDialog box = (AlertDialog) ShadowDialog.getLatestDialog();
    find(box.getWindow().getDecorView(), EditText.class, null).setText("Copy the first shot");
    box.getButton(AlertDialog.BUTTON_POSITIVE).performClick();
    until("the note goes out", () -> got.size() == 2 && c.get().isFinishing());
    assertEquals("Copy the first shot", got.get(1).getString("notes"));
  }

  @Test public void turningThePhoneWhileSavingSavesOnce() throws Exception {
    ActivityController<ShareActivity> c = share(LINK);
    ShareActivity first = c.get();
    Configuration side = new Configuration(app.getResources().getConfiguration());
    side.orientation = Configuration.ORIENTATION_LANDSCAPE; side.screenWidthDp = 844; side.screenHeightDp = 390;
    c.configurationChange(side);
    until("the card says Saved", () -> card().contains("Saved to the Inbox"));
    assertSame("the same card stays open", first, c.get());
    assertEquals(1, got.size());
  }

  @Test public void sharingOfflineIsKeptAndSentLater() throws Exception {
    connect(19); // nothing answers there
    share(LINK);
    until("the card says it waits", () -> card().contains("No connection right now"));
    assertEquals(1, Saver.outbox(app).size());
    List<JobInfo> jobs = app.getSystemService(JobScheduler.class).getAllPendingJobs();
    assertEquals(1, jobs.size());
    // Android 14 refuses (SecurityException: the app crashes) a job that waits for the network without this permission
    String[] asked = app.getPackageManager().getPackageInfo(app.getPackageName(), PackageManager.GET_PERMISSIONS).requestedPermissions;
    assertTrue("declares ACCESS_NETWORK_STATE for its network job", Arrays.asList(asked).contains(android.Manifest.permission.ACCESS_NETWORK_STATE));
    connect(server.getAddress().getPort());
    Outbox.Summary s = Saver.flushQueued(app);
    assertEquals(1, s.sent); assertEquals(0, Saver.outbox(app).size());
  }

  @Test public void somethingElseIsRefusedAtOnce() throws Exception {
    share("A made-up page https://example.com/page");
    until("the card says why", () -> card().contains("isn't a video link the library knows"));
    assertEquals(0, got.size());
  }

  @Test public void theCopiedLinkIsSaved() throws Exception {
    ((ClipboardManager) app.getSystemService(Context.CLIPBOARD_SERVICE)).setPrimaryClip(ClipData.newPlainText("", LINK));
    ActivityController<ClipboardActivity> c = Robolectric.buildActivity(ClipboardActivity.class).setup();
    c.windowFocusChanged(true);
    until("the message", () -> "Saved to the Inbox in Made Up".equals(ShadowToast.getTextOfLatestToast()));
    assertTrue(c.get().isFinishing());
  }

  @Test public void theMainScreenTakesAKeyAndListsSaves() throws Exception {
    Saver.prefs(app).edit().remove("key").commit();
    MainActivity a = Robolectric.buildActivity(MainActivity.class).setup().get();
    View root = a.findViewById(android.R.id.content);
    shot(root, "android-start");
    find(root, Button.class, "I have a save key").performClick();
    ((EditText) root.findViewById(R.id.key)).setText("vlk_123");
    find(root, Button.class, "Paste").performClick();
    assertTrue(text(root).contains("No save key was copied"));
    ((EditText) root.findViewById(R.id.key)).setText(KEY);
    find(root, Button.class, "Paste").performClick();
    until("whose key it is", () -> text(root).contains("Connected as Alex Demo"));
    Saver.saveWithOutcome(app, LINK, "android");
    MainActivity again = Robolectric.buildActivity(MainActivity.class).setup().get();
    View r = again.findViewById(android.R.id.content);
    assertTrue(text(r).contains("Recent saves"));
    shot(r, "android-main");
    find(r, Button.class, "Open your library").performClick();
    assertEquals("https://reels-video-library.pages.dev/", shadowOf(again).getNextStartedActivity().getDataString());
  }

  @Test @Config(qualifiers = "+night") public void darkMode() throws Exception {
    shot(Robolectric.buildActivity(MainActivity.class).setup().get().getWindow().getDecorView(), "android-dark");
  }

  // ---------- 0.13.0: the floating icon ----------
  static final String TIKTOK = "com.zhiliaoapp.musically";
  HelperService helper() {
    HelperService h = Robolectric.setupService(HelperService.class);
    h.onServiceConnected();
    ((ShadowAccessibilityService) shadowOf(h)).setCanDispatchGestures(true);
    return h;
  }
  static void front(HelperService h, String app, String screen) {
    AccessibilityEvent e = AccessibilityEvent.obtain(AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED);
    e.setPackageName(app); e.setClassName(screen); h.onAccessibilityEvent(e);
  }
  static List<View> over(HelperService h) { return ((ShadowWindowManagerImpl) shadowOf(h.getSystemService(WindowManager.class))).getViews(); }
  static int swipes(HelperService h) { return shadowOf(h).getGesturesDispatched().size(); }
  static void press(HelperService h, String label) {
    for (View v : over(h)) { TextView t = find(v, TextView.class, label); if (t != null) { t.performClick(); return; } }
    fail("no \"" + label + "\" on the screen");
  }
  static void seconds(int n) { shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofSeconds(n)); }
  static void touch(View v, int what, float x, float y) { MotionEvent e = MotionEvent.obtain(0, 0, what, x, y, 0); v.dispatchTouchEvent(e); e.recycle(); }

  @Test public void theIconShowsOnlyOverVideoApps() throws Exception {
    HelperService h = helper();
    front(h, "com.example.notes", "com.example.notes.MainActivity");
    assertEquals(0, over(h).size());
    front(h, TIKTOK, "com.ss.android.ugc.aweme.main.MainActivity");
    assertEquals(1, over(h).size());
    press(h, "▶");
    assertEquals("the menu opens", 2, over(h).size());
    shot(over(h).get(1), "android-menu");
    front(h, "com.example.notes", "com.example.notes.MainActivity");
    assertEquals("all gone in another app", 0, over(h).size());
    front(h, TIKTOK, "x"); press(h, "▶"); press(h, "Close icon");
    front(h, "com.example.notes", "y"); front(h, TIKTOK, "x");
    assertEquals("closed until you bring it back", 0, over(h).size());
    Saver.prefs(app).edit().putBoolean("iconOff", false).commit(); // the app's button and the tile do this
    seconds(0);
    assertEquals("back at once", 1, over(h).size());
    front(h, "com.example.notes", "y");
    Saver.prefs(app).edit().putBoolean("iconOff", true).commit(); Saver.prefs(app).edit().putBoolean("iconOff", false).commit(); seconds(0);
    assertEquals("but not over other apps", 0, over(h).size());
  }

  @Test public void autoScrollSwipesOnlyAfterStartAndStopsWhenYouLeave() throws Exception {
    Saver.prefs(app).edit().putString("times", "2, 4").commit();
    HelperService h = helper();
    front(h, TIKTOK, "x");
    seconds(30);
    assertEquals("nothing by itself", 0, swipes(h));
    press(h, "▶"); press(h, "Start auto scroll");
    seconds(2); assertEquals(1, swipes(h));
    seconds(3); assertEquals(1, swipes(h));
    seconds(1); assertEquals(2, swipes(h));
    Path p = shadowOf(h).getGesturesDispatched().get(0).description().getStroke(0).getPath();
    RectF r = new RectF(); p.computeBounds(r, true);
    assertTrue("up through the middle: " + r, r.height() > 600 && r.width() < 1 && r.left == 390f);
    front(h, "com.example.notes", "y");
    seconds(60); assertEquals("stopped on leaving", 2, swipes(h));
    front(h, TIKTOK, "x");
    seconds(60); assertEquals("and stays stopped", 2, swipes(h));
  }

  @Test public void autoScrollStopsAtTheLimitAndOnThePress() throws Exception {
    Saver.prefs(app).edit().putString("times", "2").putInt("limit", 3).commit();
    HelperService h = helper();
    front(h, TIKTOK, "x"); press(h, "▶"); press(h, "Start auto scroll");
    seconds(60);
    assertEquals(3, swipes(h));
    assertEquals("Auto scroll stopped after 3 videos", ShadowToast.getTextOfLatestToast());
    press(h, "▶"); press(h, "Start auto scroll"); seconds(2);
    over(h).get(0).performClick(); seconds(60);
    assertEquals("the red icon stops it", 4, swipes(h));
    press(h, "▶"); press(h, "Start auto scroll");
    app.sendBroadcast(new Intent(Intent.ACTION_SCREEN_OFF)); seconds(60);
    assertEquals("screen off stops it", 4, swipes(h));
  }

  @Test public void touchingTheVideoGivesItMoreTime() throws Exception {
    Saver.prefs(app).edit().putString("times", "5").commit();
    HelperService h = helper();
    front(h, TIKTOK, "x"); press(h, "▶"); press(h, "Start auto scroll");
    seconds(4);
    touch(over(h).get(0), MotionEvent.ACTION_OUTSIDE, 0, 0);
    seconds(2); assertEquals(0, swipes(h));
    seconds(1); assertEquals(1, swipes(h));
  }

  @Test public void theIconIsDraggedAndRemembered() throws Exception {
    HelperService h = helper();
    front(h, TIKTOK, "x");
    View icon = over(h).get(0);
    touch(icon, MotionEvent.ACTION_DOWN, 10, 600); touch(icon, MotionEvent.ACTION_MOVE, 510, 900);
    assertEquals("the ✕ shows while it is dragged", 2, over(h).size());
    touch(icon, MotionEvent.ACTION_UP, 510, 900);
    WindowManager.LayoutParams at = (WindowManager.LayoutParams) icon.getLayoutParams();
    assertEquals("it goes to the nearer side", 780 - 96, at.x);
    assertEquals(780 - 96, Saver.prefs(app).getInt("iconX", -1));
    assertEquals("a drag isn't a press", 1, over(h).size());
  }

  @Test public void droppingTheIconOnTheCrossClosesIt() throws Exception {
    HelperService h = helper();
    front(h, TIKTOK, "x");
    View icon = over(h).get(0);
    WindowManager.LayoutParams at = (WindowManager.LayoutParams) icon.getLayoutParams();
    float y = 1688 - 96 - 72 - at.y; // from the icon's middle to the cross's
    touch(icon, MotionEvent.ACTION_DOWN, 0, 0); touch(icon, MotionEvent.ACTION_MOVE, 390 - 48, y); touch(icon, MotionEvent.ACTION_UP, 390 - 48, y);
    seconds(0);
    assertEquals(0, over(h).size());
    assertTrue(Saver.prefs(app).getBoolean("iconOff", false));
    View root = Robolectric.buildActivity(MainActivity.class).setup().get().findViewById(android.R.id.content);
    assertNotNull(root);
  }

  // ---------- 0.19.0: Connect this phone ----------
  MainActivity handOver(String code, String key) {
    Robolectric.buildActivity(ConnectActivity.class, new Intent(Intent.ACTION_VIEW, Uri.parse("videolibrary://connect")).putExtra("code", code).putExtra("key", key)).setup();
    return Robolectric.buildActivity(MainActivity.class).setup().get();
  }
  @Test public void connectTakesTheKeyOnlyWithItsOwnCodeAndOnce() throws Exception {
    Saver.prefs(app).edit().remove("key").commit();
    MainActivity a = Robolectric.buildActivity(MainActivity.class).setup().get();
    handOver(null, KEY); handOver("", KEY);
    assertFalse("nobody pressed Connect", Saver.configured(app));
    find(a.findViewById(android.R.id.content), Button.class, "Connect this phone").performClick();
    String page = shadowOf(a).getNextStartedActivity().getDataString();
    assertTrue(page, page.matches("https://reels-video-library\\.pages\\.dev/#/connect-phone/[0-9a-f]{32}"));
    String code = page.substring(page.length() - 32);
    handOver("0".repeat(32), KEY);
    assertFalse("another code", Saver.configured(app));
    handOver(code, "vlk_123");
    assertFalse("not a key", Saver.configured(app));
    View root = handOver(code, KEY).findViewById(android.R.id.content);
    until("whose library it is", () -> text(root).contains("Connected as Alex Demo"));
    assertEquals(KEY, KeyBox.get(Saver.prefs(app)));
    handOver(code, "vlk_" + "f".repeat(48));
    assertEquals("the code works once", KEY, KeyBox.get(Saver.prefs(app)));
    // Disconnect cancels the key in the library too
    find(root, Button.class, "Disconnect").performClick();
    ((AlertDialog) ShadowDialog.getLatestDialog()).getButton(AlertDialog.BUTTON_POSITIVE).performClick();
    until("the library is told", () -> !got.isEmpty() && got.get(got.size() - 1).optBoolean("disconnect"));
    assertFalse(Saver.configured(app));
  }
  @Test public void anOldConnectCodeIsRefused() throws Exception {
    Saver.prefs(app).edit().remove("key").commit();
    String page = ConnectActivity.start(app).getDataString();
    Saver.prefs(app).edit().putLong("connectAt", System.currentTimeMillis() - 16 * 60000L).commit();
    handOver(page.substring(page.length() - 32), KEY);
    assertFalse(Saver.configured(app));
  }

  @Test public void theIconKeepsItsSideWhenThePhoneIsTurned() throws Exception {
    Saver.prefs(app).edit().putInt("iconX", 780 - 96).putInt("iconY", 1688 - 96).commit();
    HelperService h = helper();
    front(h, TIKTOK, "x");
    press(h, "▶");
    RuntimeEnvironment.setQualifiers("w844dp-h390dp-land-xhdpi");
    h.onConfigurationChanged(h.getResources().getConfiguration());
    assertEquals("the menu closes", 1, over(h).size());
    WindowManager.LayoutParams at = (WindowManager.LayoutParams) over(h).get(0).getLayoutParams();
    assertEquals(1688 - 96, at.x);
    assertEquals(780 - 96, at.y);
  }

  // ---------- 0.13.0: Download ----------
  static WebView web(GrabActivity a) { return find2(a.findViewById(android.R.id.content), WebView.class); }
  static <T extends View> T find2(View v, Class<T> type) {
    if (type.isInstance(v)) return type.cast(v);
    if (v instanceof ViewGroup) for (int i = 0; i < ((ViewGroup) v).getChildCount(); i++) { T t = find2(((ViewGroup) v).getChildAt(i), type); if (t != null) return t; }
    return null;
  }
  GrabActivity grab(String text) { return Robolectric.buildActivity(GrabActivity.class, new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text)).setup().get(); }

  @Test public void downloadTurnsDownWhatItCant() throws Exception {
    GrabActivity a = grab("https://youtu.be/abcdefghijk");
    assertTrue(text(a.findViewById(android.R.id.content)).contains("YouTube doesn't give out its video files"));
    assertNull(web(a));
    assertNull(web(grab("https://example.com/video.mp4")));
  }

  @Test public void downloadSaysSoWhenOfflineAndTriesAgain() throws Exception {
    GrabActivity a = grab(LINK);
    WebView w = web(a);
    android.webkit.WebResourceRequest page = (android.webkit.WebResourceRequest) java.lang.reflect.Proxy.newProxyInstance(getClass().getClassLoader(), new Class<?>[] { android.webkit.WebResourceRequest.class }, (p, m, x) -> m.getName().equals("isForMainFrame") ? (Object) true : null);
    android.webkit.WebResourceError off = new OfflineError();
    shadowOf(w).getWebViewClient().onReceivedError(w, page, off);
    String said = text(a.findViewById(android.R.id.content));
    assertTrue(said, said.contains("couldn't be reached") && said.contains("Try again"));
    assertNull(web(a));
  }
  static class OfflineError extends android.webkit.WebResourceError {
    @Override public int getErrorCode() { return android.webkit.WebViewClient.ERROR_HOST_LOOKUP; }
    @Override public CharSequence getDescription() { return ""; }
  }

  @Test public void aShareWithoutAKeySaysWhatToDo() throws Exception {
    Saver.prefs(app).edit().remove("key").commit();
    ActivityController<ShareActivity> c = share(LINK);
    until("the card says so", () -> card().contains("Connect this phone first"));
    ((AlertDialog) ShadowDialog.getLatestDialog()).getButton(AlertDialog.BUTTON_NEUTRAL).performClick();
    assertEquals(MainActivity.class.getName(), shadowOf(c.get()).getNextStartedActivity().getComponent().getClassName());
  }

  @Test public void theCopiedKeyIsPasted() throws Exception {
    Saver.prefs(app).edit().remove("key").commit();
    ((ClipboardManager) app.getSystemService(Context.CLIPBOARD_SERVICE)).setPrimaryClip(ClipData.newPlainText("", "My key: " + KEY + "\n"));
    View root = Robolectric.buildActivity(MainActivity.class).setup().get().findViewById(android.R.id.content);
    find(root, Button.class, "I have a save key").performClick();
    find(root, Button.class, "Paste").performClick();
    until("whose key it is", () -> text(root).contains("Connected as Alex Demo"));
    assertEquals(KEY, Saver.prefs(app).getString("key", ""));
  }

  @Test public void downloadOpensTheVideosOwnPageAndKeepsTheFile() throws Exception {
    GrabActivity a = grab(LINK);
    WebView w = web(a);
    assertEquals("https://www.tiktok.com/@made.up.kitchen/video/7400000000000000001", shadowOf(w).getLastLoadedUrl());
    assertTrue("a computer's page, with the app's name", w.getSettings().getUserAgentString().matches("Mozilla/5.0 \\(X11; Linux x86_64\\).*VideoLibrarySaver"));
    seconds(1);
    java.util.regex.Matcher m = java.util.regex.Pattern.compile("'([0-9a-f-]{36})'").matcher(shadowOf(w).getLastEvaluatedJavascript());
    assertTrue(m.find());
    String token = m.group(1);
    Object page = shadowOf(w).getJavascriptInterface("VLApp");
    ByteArrayOutputStream file = new ByteArrayOutputStream();
    for (int i = 0; i < 20; i++) shadowOf(app.getContentResolver()).registerOutputStream(Uri.parse("content://media/external/video/media/" + i), file);
    java.lang.reflect.Method begin = page.getClass().getDeclaredMethod("begin", String.class, String.class, String.class, int.class);
    java.lang.reflect.Method piece = page.getClass().getDeclaredMethod("piece", String.class, String.class), done = page.getClass().getDeclaredMethod("done", String.class);
    begin.setAccessible(true); piece.setAccessible(true); done.setAccessible(true);
    String half = Base64.getEncoder().encodeToString(new byte[1500]);
    begin.invoke(page, "someone-else", "bad", "x", 1); piece.invoke(page, "someone-else", half);
    assertEquals("the page's own scripts can't hand over a file", 0, file.size());
    begin.invoke(page, token, "Made-up video", "made.up.kitchen", 1080); piece.invoke(page, token, half); piece.invoke(page, token, half); done.invoke(page, token);
    seconds(1);
    assertEquals(3000, file.size());
    String said = text(a.findViewById(android.R.id.content));
    assertTrue(said, said.contains("Saved to your gallery (Movies/Video Library/@made.up.kitchen)") && said.contains("Open video"));
    assertNull("the page closes", web(a));
  }

  @Test public void theShareCardOffersDownload() throws Exception {
    ActivityController<ShareActivity> c = share(LINK);
    until("the card says Saved", () -> card().contains("Saved to the Inbox in Made Up"));
    ((AlertDialog) ShadowDialog.getLatestDialog()).getButton(AlertDialog.BUTTON_NEGATIVE).performClick();
    Intent next = shadowOf(c.get()).getNextStartedActivity();
    assertEquals(GrabActivity.class.getName(), next.getComponent().getClassName());
    assertEquals(LINK, next.getStringExtra(GrabActivity.EXTRA_LINK).trim());
  }

  @Test public void theCopiedLinkIsDownloaded() throws Exception {
    ((ClipboardManager) app.getSystemService(Context.CLIPBOARD_SERVICE)).setPrimaryClip(ClipData.newPlainText("", LINK));
    ActivityController<ClipboardActivity> c = Robolectric.buildActivity(ClipboardActivity.class, new Intent().putExtra(ClipboardActivity.EXTRA_DOWNLOAD, true)).setup();
    c.windowFocusChanged(true);
    assertEquals(GrabActivity.class.getName(), shadowOf(c.get()).getNextStartedActivity().getComponent().getClassName());
    assertEquals(0, got.size());
  }

  // ---------- 0.13.0: Competitors ----------
  @Test public void aSharedVideosCreatorGoesToCompetitors() throws Exception {
    ActivityController<CompetitorActivity> c = Robolectric.buildActivity(CompetitorActivity.class, new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, LINK)).setup();
    until("the message", () -> "@made.up is now in Competitors in Made Up".equals(ShadowToast.getTextOfLatestToast()));
    assertTrue(c.get().isFinishing());
    assertTrue(got.get(0).getBoolean("competitor"));
    assertEquals("nothing else is sent", 1, got.size());
  }

  @Test public void whenOnlyThePageNamesTheCreatorItIsOpened() throws Exception {
    String reel = "https://www.instagram.com/reel/Cmadeup123/";
    ActivityController<CompetitorActivity> c = Robolectric.buildActivity(CompetitorActivity.class, new Intent().putExtra(CompetitorActivity.EXTRA_LINK, reel)).setup();
    until("the page opens", () -> c.get().isFinishing());
    Intent next = shadowOf(c.get()).getNextStartedActivity();
    GrabActivity a = Robolectric.buildActivity(GrabActivity.class, next).setup().get();
    seconds(1);
    WebView w = web(a);
    java.util.regex.Matcher m = java.util.regex.Pattern.compile("'([0-9a-f-]{36})',null,true").matcher(shadowOf(w).getLastEvaluatedJavascript());
    assertTrue(shadowOf(w).getLastEvaluatedJavascript(), m.find());
    Object page = shadowOf(w).getJavascriptInterface("VLApp");
    java.lang.reflect.Method creator = page.getClass().getDeclaredMethod("creator", String.class, String.class, String.class);
    creator.setAccessible(true);
    creator.invoke(page, "someone-else", "https://www.instagram.com/x/", "");
    assertEquals(1, got.size());
    creator.invoke(page, m.group(1), "https://www.instagram.com/made.up/", "");
    until("it says so", () -> text(a.findViewById(android.R.id.content)).contains("is now in Competitors"));
    assertEquals("https://www.instagram.com/made.up/", got.get(1).getString("creator_url"));
  }

  @Test public void theShareCardOffersCompetitors() throws Exception {
    ActivityController<ShareActivity> c = share(LINK);
    until("the card says Saved", () -> card().contains("Saved to the Inbox in Made Up"));
    shot(ShadowDialog.getLatestDialog().getWindow().getDecorView(), "android-card");
    find(ShadowDialog.getLatestDialog().getWindow().getDecorView(), Button.class, "Add creator to Competitors").performClick();
    assertEquals(CompetitorActivity.class.getName(), shadowOf(c.get()).getNextStartedActivity().getComponent().getClassName());
  }

  @Test public void theCopiedCreatorIsAdded() throws Exception {
    ((ClipboardManager) app.getSystemService(Context.CLIPBOARD_SERVICE)).setPrimaryClip(ClipData.newPlainText("", LINK));
    HelperService h = helper();
    front(h, "com.ss.android.ugc.aweme", "x"); press(h, "▶"); press(h, "Add copied creator");
    ActivityController<ClipboardActivity> c = Robolectric.buildActivity(ClipboardActivity.class, shadowOf(h).getNextStartedActivity()).setup();
    c.windowFocusChanged(true);
    assertEquals(CompetitorActivity.class.getName(), shadowOf(c.get()).getNextStartedActivity().getComponent().getClassName());
  }
}
