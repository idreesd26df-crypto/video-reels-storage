package app.videolibrary.saver;
/** Test-only door into the package-private Saver. */
public final class SaverAccess {
  public static boolean validAddress(String a) { return Saver.validAddress(a); }
  public static boolean validKey(String k) { return Saver.validKey(k); }
  public static String post(String addr, String key, String text, String via) { return Saver.post(addr, key, text, via); }
  public static String[] acceptConfig(String json, String builtInUrl) { return Connection.accept(json, builtInUrl); }
  public static String[] fetchConfig(String configUrl, String builtInUrl, int timeoutMs) { return Connection.fetch(configUrl, builtInUrl, timeoutMs); }
  public static boolean hasBuiltIn(String u, String c) { return Connection.hasBuiltIn(u, c); }
  public static String saveAddress(String u) { return Connection.saveAddress(u); }
}
