import app.videolibrary.saver.SaverAccess;

/** Runs the Android app's save request on a normal JVM against the local quick-save function (made-up data). */
public class SaverCheck {
  public static void main(String[] a) throws Exception {
    String addr = a[0], key = a[1], link = a[2];
    check(SaverAccess.validAddress("https://abcd1234.supabase.co/functions/v1/quick-save"), "accepts a Supabase save address");
    check(!SaverAccess.validAddress("http://abcd1234.supabase.co/functions/v1/quick-save"), "refuses http");
    check(!SaverAccess.validAddress("https://evil.example.com/steal"), "refuses other addresses");
    check(SaverAccess.validKey(key), "accepts a real save key");
    check(!SaverAccess.validKey("vlk_123"), "refuses a short key");
    String first = SaverAccess.post(addr, key, "Look https://youtu.be/" + link + "?si=x", "android");
    System.out.println("first answer: " + first);
    check(first.startsWith("Saved to the Inbox"), "the first share is saved");
    String again = SaverAccess.post(addr, key, "https://www.youtube.com/watch?v=" + link, "android");
    System.out.println("second answer: " + again);
    check(again.startsWith("Already in"), "the same link again says who saved it");
    String bad = SaverAccess.post(addr, "vlk_000000000000000000000000000000000000000000000000", "https://youtu.be/" + link, "android");
    check(bad.contains("not valid"), "a wrong key is refused");
    System.out.println("ANDROID SAVER CHECKS PASSED");
  }
  static void check(boolean ok, String what) { if (!ok) throw new AssertionError("FAIL: " + what); System.out.println("PASS: " + what); }
}
