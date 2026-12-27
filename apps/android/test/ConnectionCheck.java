import app.videolibrary.saver.SaverAccess;

/** Checks the Android app's built-in connection logic on a normal JVM (made-up values only, no network). */
public class ConnectionCheck {
  public static void main(String[] a) {
    String url = "https://abcdefghijklmnop.supabase.co";
    String jwt = "eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoiYW5vbiJ9.fake";
    String pub = "sb_publishable_madeUpKey_123-abc";
    check(SaverAccess.hasBuiltIn(url, "https://config.example.workers.dev/config"), "a built-in project + https config URL");
    check(!SaverAccess.hasBuiltIn("", ""), "empty values mean no built-in library");
    check(!SaverAccess.hasBuiltIn(url, "http://config.example.workers.dev/config"), "refuses an http config URL");
    check(!SaverAccess.hasBuiltIn("https://example.com", "https://config.example.workers.dev/config"), "refuses a non-Supabase project URL");
    check(SaverAccess.saveAddress(url).equals(url + "/functions/v1/quick-save"), "save address from the project URL");
    check(SaverAccess.validAddress(SaverAccess.saveAddress(url)), "the filled-in save address passes the address check");
    String[] ok = SaverAccess.acceptConfig("{\"supabaseUrl\":\"" + url + "\",\"anonKey\":\"" + jwt + "\"}", url);
    check(ok != null && ok[0].equals(url) && ok[1].equals(jwt), "accepts a JWT for the built-in project");
    check(SaverAccess.acceptConfig("{\"supabaseUrl\":\"" + url + "\",\"anonKey\":\"" + pub + "\"}", url) != null, "accepts a publishable key");
    check(SaverAccess.acceptConfig("{\"supabaseUrl\":\"https://otherproject1234.supabase.co\",\"anonKey\":\"" + jwt + "\"}", url) == null, "refuses another project");
    check(SaverAccess.acceptConfig("{\"supabaseUrl\":\"" + url + "/\",\"anonKey\":\"" + jwt + "\"}", url) == null, "refuses a look-alike address");
    check(SaverAccess.acceptConfig("{\"supabaseUrl\":\"" + url + "\",\"anonKey\":\"sb_secret_madeUpKey_123456\"}", url) == null, "refuses a secret key");
    check(SaverAccess.acceptConfig("{\"supabaseUrl\":\"" + url + "\",\"anonKey\":12345678901234567890}", url) == null, "refuses a non-string key");
    check(SaverAccess.acceptConfig("{\"error\":\"not configured\"}", url) == null, "refuses the not-configured answer");
    check(SaverAccess.acceptConfig("<html>", url) == null, "refuses junk");
    check(SaverAccess.fetchConfig("https://config.example.workers.dev/config", "", 1000) == null, "never fetches without a built-in library");
    check(SaverAccess.fetchConfig("https://127.0.0.1:1/config", url, 1000) == null, "an unreachable server gives null");
    System.out.println("ANDROID CONNECTION CHECKS PASSED");
  }
  static void check(boolean ok, String what) { if (!ok) throw new AssertionError("FAIL: " + what); System.out.println("PASS: " + what); }
}
