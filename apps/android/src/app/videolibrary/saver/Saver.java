package app.videolibrary.saver;

import android.content.Context;
import android.content.SharedPreferences;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import org.json.JSONObject;

/** Sends one shared or copied link to the library's quick-save function with the personal save key. */
final class Saver {
  static final String PREFS = "saver";

  static SharedPreferences prefs(Context c) { return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE); }

  static boolean configured(Context c) {
    SharedPreferences p = prefs(c);
    return validAddress(address(p)) && validKey(p.getString("key", ""));
  }

  /** The save address: always the built-in library's quick-save function (an address saved by an older version is ignored). */
  static String address(SharedPreferences p) {
    return Connection.hasBuiltIn() ? Connection.saveAddress(BuildValues.SUPABASE_URL) : p.getString("address", "");
  }

  /** Only an https Supabase function address is accepted, so the key never goes anywhere else by mistake. */
  static boolean validAddress(String a) {
    return a != null && a.matches("^https://[A-Za-z0-9.-]+(:[0-9]{2,5})?/functions/v1/quick-save(\\?format=text)?$");
  }

  static boolean validKey(String k) { return k != null && k.matches("^vlk_[0-9a-f]{48}$"); }

  /** Returns the server's one-line answer, e.g. "Saved to the Inbox in My library". Runs on a background thread. */
  static String save(Context c, String text, String via) {
    SharedPreferences p = prefs(c);
    String address = address(p), key = p.getString("key", "");
    if (!validAddress(address) || !validKey(key)) return "Open Video Library Saver and paste your save key first.";
    if (text == null || text.trim().isEmpty()) return "Nothing to save. Copy or share a video link first.";
    return post(address, key, text, via);
  }

  /** The request itself, without the checks above (tests call it against a local server). */
  static String post(String address, String key, String text, String via) {
    HttpURLConnection conn = null;
    try {
      String target = address.contains("?") ? address : address + "?format=text";
      conn = (HttpURLConnection) new URL(target).openConnection();
      conn.setConnectTimeout(10000);
      conn.setReadTimeout(20000);
      conn.setRequestMethod("POST");
      conn.setInstanceFollowRedirects(false);
      conn.setRequestProperty("Content-Type", "application/json");
      conn.setRequestProperty("x-save-key", key);
      conn.setDoOutput(true);
      JSONObject body = new JSONObject();
      body.put("text", text.length() > 2000 ? text.substring(0, 2000) : text);
      body.put("saved_via", via);
      OutputStream out = conn.getOutputStream();
      out.write(body.toString().getBytes("UTF-8"));
      out.close();
      int status = conn.getResponseCode();
      InputStream in = status >= 400 ? conn.getErrorStream() : conn.getInputStream();
      String answer = in == null ? "" : read(in);
      if (answer.length() > 300) answer = answer.substring(0, 300);
      if (answer.trim().isEmpty()) answer = status < 400 ? "Saved" : "Saving failed (" + status + ")";
      return answer;
    } catch (Exception e) {
      return "No connection. Try again when you're online.";
    } finally {
      if (conn != null) conn.disconnect();
    }
  }

  private static String read(InputStream in) throws java.io.IOException {
    ByteArrayOutputStream buf = new ByteArrayOutputStream();
    byte[] b = new byte[4096];
    int n;
    while ((n = in.read(b)) > 0 && buf.size() < 8192) buf.write(b, 0, n);
    in.close();
    return buf.toString("UTF-8");
  }

  private Saver() {}
}
