import app.videolibrary.saver.SaverAccess;
import com.sun.net.httpserver.HttpServer;
import java.io.OutputStream;
import java.net.InetSocketAddress;

/** 0.8.2: "Connected as …" for the save key on the phone, against a local made-up server. */
public class AccountCheck {
  public static void main(String[] a) throws Exception {
    final String good = "vlk_" + "a".repeat(48);
    final String[] lastBody = { "" };
    HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    server.createContext("/functions/v1/quick-save", ex -> {
      lastBody[0] = new String(ex.getRequestBody().readAllBytes(), "UTF-8");
      boolean ok = good.equals(ex.getRequestHeaders().getFirst("x-save-key"));
      byte[] out = (ok ? "Connected as Alex Demo (a•••@example.com) · saves go to Made Up Library" : "This save key is not valid. Make a new one in Settings.").getBytes("UTF-8");
      ex.sendResponseHeaders(ok ? 200 : 401, out.length);
      try (OutputStream o = ex.getResponseBody()) { o.write(out); }
    });
    server.start();
    String addr = "http://127.0.0.1:" + server.getAddress().getPort() + "/functions/v1/quick-save";
    Object[] r = SaverAccess.whoami(addr, good, 2000, 2000);
    check((Integer) r[0] == 200 && ((String) r[1]).startsWith("Connected as Alex Demo"), "names the account the key belongs to");
    check(lastBody[0].contains("\"whoami\":true") && !lastBody[0].contains("text"), "asks with whoami only (no link is saved)");
    r = SaverAccess.whoami(addr, "vlk_" + "b".repeat(48), 2000, 2000);
    check((Integer) r[0] == 401, "a cancelled or mistyped key answers 401");
    // A normal save still sends the link (the request code was shared with whoami)
    Object[] s = SaverAccess.send(addr, good, "https://youtu.be/abcdefghijk", "android", 2000, 2000);
    check((Integer) s[0] == 200 && lastBody[0].contains("youtu.be") && lastBody[0].contains("\"saved_via\":\"android\""), "saves still send the link and where it came from");
    server.stop(0);
    Object[] off = SaverAccess.whoami("http://127.0.0.1:9/functions/v1/quick-save", good, 500, 500);
    check((Integer) off[0] == 0, "offline: no answer, the last known name stays on screen");
    System.out.println("AccountCheck: all passed");
  }
  static void check(boolean ok, String what) { if (!ok) throw new AssertionError("FAIL: " + what); System.out.println("PASS: " + what); }
}
