package app.videolibrary.saver;

import android.content.SharedPreferences;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import org.json.JSONObject;

/**
 * The library built into this app: its project URL comes from the build (BuildValues), its public key from the
 * config worker. A fetched answer is used only when it names exactly the built-in project and carries a public key.
 */
final class Connection {
  static final String PREF_URL = "supabaseUrl";
  static final String PREF_KEY = "anonKey";

  static boolean validProjectUrl(String u) { return u != null && u.matches("^https://[a-z0-9-]+\\.supabase\\.co$"); }

  /** A public anon key (JWT: three base64url parts) or a publishable key. */
  static boolean looksLikePublicKey(String k) {
    return k != null && k.length() >= 20 && k.length() <= 2000
        && (k.matches("^[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+$") || k.matches("^sb_publishable_[A-Za-z0-9_-]+$"));
  }

  static boolean hasBuiltIn() { return hasBuiltIn(BuildValues.SUPABASE_URL, BuildValues.CONFIG_URL); }
  static boolean hasBuiltIn(String supabaseUrl, String configUrl) {
    return validProjectUrl(supabaseUrl) && configUrl != null && configUrl.matches("^https://[^\\s/?#]+/\\S*$");
  }

  /** The quick-save function of a project, e.g. https://abcd.supabase.co/functions/v1/quick-save */
  static String saveAddress(String supabaseUrl) { return supabaseUrl + "/functions/v1/quick-save"; }

  /** {supabaseUrl, anonKey} when the answer is acceptable, else null. */
  static String[] accept(String json, String builtInUrl) {
    try {
      JSONObject j = new JSONObject(json);
      Object u = j.opt("supabaseUrl"), k = j.opt("anonKey");
      if (!(u instanceof String) || !(k instanceof String)) return null;
      if (!validProjectUrl(builtInUrl) || !u.equals(builtInUrl) || !looksLikePublicKey((String) k)) return null;
      return new String[] { (String) u, (String) k };
    } catch (Exception e) {
      return null;
    }
  }

  /** Fetches and checks the config. Never throws; null on any failure. Runs on a background thread. */
  static String[] fetch(String configUrl, String builtInUrl, int timeoutMs) {
    if (!hasBuiltIn(builtInUrl, configUrl)) return null;
    HttpURLConnection conn = null;
    try {
      conn = (HttpURLConnection) new URL(configUrl).openConnection();
      conn.setConnectTimeout(timeoutMs);
      conn.setReadTimeout(timeoutMs);
      conn.setInstanceFollowRedirects(false);
      conn.setRequestProperty("Accept", "application/json");
      if (conn.getResponseCode() != 200) return null;
      InputStream in = conn.getInputStream();
      ByteArrayOutputStream buf = new ByteArrayOutputStream();
      byte[] b = new byte[4096];
      int n;
      while ((n = in.read(b)) > 0) { buf.write(b, 0, n); if (buf.size() > 10000) { in.close(); return null; } }
      in.close();
      return accept(buf.toString("UTF-8"), builtInUrl);
    } catch (Exception e) {
      return null;
    } finally {
      if (conn != null) conn.disconnect();
    }
  }

  /** True when the built-in library's connection has been fetched and saved on this phone. */
  static boolean saved(SharedPreferences p) {
    return validProjectUrl(p.getString(PREF_URL, "")) && looksLikePublicKey(p.getString(PREF_KEY, ""));
  }

  static void save(SharedPreferences p, String[] c) { p.edit().putString(PREF_URL, c[0]).putString(PREF_KEY, c[1]).apply(); }

  private Connection() {}
}
