package app.videolibrary.saver;

import static org.junit.Assert.*;
import static org.robolectric.Shadows.shadowOf;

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
import android.os.Looper;
import android.view.View;
import android.view.ViewGroup;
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
import org.robolectric.shadows.ShadowDialog;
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
      String body = new String(x.getRequestBody().readAllBytes(), "UTF-8"), say;
      try { JSONObject j = new JSONObject(body); got.add(j); say = j.optBoolean("whoami") ? "Connected as Alex Demo (a•••@example.com) · saves go to Made Up" : "Saved to the Inbox in Made Up"; } catch (Exception e) { throw new IOException(e); }
      byte[] b = say.getBytes("UTF-8"); x.sendResponseHeaders(200, b.length); x.getResponseBody().write(b); x.close();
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
    until("the card says why", () -> card().contains("isn't a YouTube, TikTok or Instagram link"));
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
    find(root, EditText.class, null).setText("vlk_123");
    find(root, Button.class, "Save settings").performClick();
    assertTrue(text(root).contains("48 letters and digits"));
    find(root, EditText.class, null).setText(KEY);
    find(root, Button.class, "Save settings").performClick();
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
}
