import app.videolibrary.saver.SaverAccess;
import com.sun.net.httpserver.HttpServer;
import java.io.OutputStream;
import java.net.InetSocketAddress;

/** The Android app's offline outbox and request time limits, on a normal JVM with a local made-up server. */
public class OutboxCheck {
  public static void main(String[] a) throws Exception {
    SaverAccess.Box box = new SaverAccess.Box();
    check(box.add("https://youtu.be/abcdefghijk") == 1, "keeps a save made offline");
    check(box.add("https://youtu.be/abcdefghijk") == 1, "the same link twice is kept once");
    box.add("https://youtu.be/bbbbbbbbbbb"); box.add("not a video");
    int[] r = box.flush(new int[] { 0 });
    check(r[0] == 0 && r[1] == 3, "still offline: nothing sent, all three kept");
    r = box.flush(new int[] { 200, 503 });
    check(r[0] == 1 && r[1] == 2, "server busy: the first went, the rest wait");
    r = box.flush(new int[] { 200, 400 });
    check(r[0] == 1 && r[1] == 0 && r[2] == 1, "a refused save is dropped and reported, not retried forever");
    // A share that arrives while a retry is sending is kept, not overwritten
    final SaverAccess.Box race = new SaverAccess.Box();
    race.add("https://youtu.be/aaaaaaaaaaa");
    int[] rr = race.flushWhile(new Runnable() { public void run() { race.add("https://youtu.be/ccccccccccc"); } });
    check(rr[0] == 1 && race.size() == 1, "a save added during a retry is kept");
    for (int i = 0; i < 120; i++) box.add("https://www.tiktok.com/@made.up/video/74000000000000" + (10000 + i));
    check(box.size() == 100, "keeps at most 100");

    // A server that answers, one that is slow, one that refuses
    HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    server.createContext("/functions/v1/quick-save", ex -> {
      String q = ex.getRequestURI().toString();
      byte[] body;
      int status = 200;
      if (q.contains("slow")) { try { Thread.sleep(3000); } catch (InterruptedException ignored) {} body = "late".getBytes("UTF-8"); }
      else if (ex.getRequestHeaders().getFirst("x-save-key").endsWith("0")) { status = 401; body = "This save key is not valid. Make a new one in Settings.".getBytes("UTF-8"); }
      else if (q.contains("note")) { String sent = new String(ex.getRequestBody().readAllBytes(), "UTF-8"); body = (sent.contains("\"notes\":\"Try it with the made-up blender\"") ? "noted" : "no note: " + sent).getBytes("UTF-8"); }
      else if (q.contains("busy")) { status = 503; body = "The library is slow to answer right now. Try again in a moment.".getBytes("UTF-8"); }
      else body = "Saved to the Inbox in Made Up Library".getBytes("UTF-8");
      ex.sendResponseHeaders(status, body.length);
      OutputStream o = ex.getResponseBody(); o.write(body); o.close();
    });
    server.setExecutor(java.util.concurrent.Executors.newCachedThreadPool(r2 -> { Thread t = new Thread(r2); t.setDaemon(true); return t; }));
    server.start();
    String base = "http://127.0.0.1:" + server.getAddress().getPort() + "/functions/v1/quick-save";
    String key = "vlk_" + "1".repeat(48);
    Object[] ok = SaverAccess.send(base + "?format=text", key, "https://youtu.be/abcdefghijk", "android", 2000, 2000);
    check((int) ok[0] == 200 && ok[1].equals("Saved to the Inbox in Made Up Library"), "a save gets the server's one-line answer");
    Object[] noted = SaverAccess.sendNote(base + "?format=text&note=1", key, "https://youtu.be/abcdefghijk", "  Try it with the made-up blender ", 2000, 2000);
    check((int) noted[0] == 200 && noted[1].equals("noted"), "Add note sends the note with the link, trimmed");
    Object[] plain = SaverAccess.send(base + "?format=text&note=1", key, "https://youtu.be/abcdefghijk", "android", 2000, 2000);
    check(((String) plain[1]).startsWith("no note") && !((String) plain[1]).contains("notes"), "a plain save sends no note field");
    long t0 = System.currentTimeMillis();
    Object[] slow = SaverAccess.send(base + "?format=text&slow=1", key, "https://youtu.be/abcdefghijk", "android", 2000, 500);
    check((int) slow[0] == 0 && (boolean) slow[2] && System.currentTimeMillis() - t0 < 2500, "a slow answer times out and counts as retry-later");
    Object[] busy = SaverAccess.send(base + "?format=text&busy=1", key, "https://youtu.be/abcdefghijk", "android", 2000, 2000);
    check((int) busy[0] == 503 && (boolean) busy[2], "server busy counts as retry-later");
    Object[] bad = SaverAccess.send(base + "?format=text", "vlk_" + "0".repeat(48), "https://youtu.be/abcdefghijk", "android", 2000, 2000);
    check((int) bad[0] == 401 && !(boolean) bad[2] && ((String) bad[1]).contains("not valid"), "a wrong key is a clear refusal, not retried");
    Object[] off = SaverAccess.send("http://127.0.0.1:1/functions/v1/quick-save", key, "x", "android", 1000, 1000);
    check((int) off[0] == 0 && (boolean) off[2], "no server at all counts as offline");
    server.stop(0);
    System.out.println("ANDROID OUTBOX CHECKS PASSED");
  }
  static void check(boolean ok, String what) { if (!ok) { System.out.println("FAIL: " + what); System.exit(1); } System.out.println("PASS: " + what); }
}
