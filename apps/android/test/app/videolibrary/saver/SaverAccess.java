package app.videolibrary.saver;
/** Test-only door into the package-private Saver. */
public final class SaverAccess {
  public static boolean validAddress(String a) { return Saver.validAddress(a); }
  public static boolean validKey(String k) { return Saver.validKey(k); }
  public static String post(String addr, String key, String text, String via) { return Saver.post(addr, key, text, via); }
}
