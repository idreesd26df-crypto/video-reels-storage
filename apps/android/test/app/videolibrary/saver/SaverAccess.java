package app.videolibrary.saver;
/** Test-only door into the package-private Saver. */
public final class SaverAccess {
  public static boolean validAddress(String a) { return Saver.validAddress(a); }
  public static boolean validKey(String k) { return Saver.validKey(k); }
  public static boolean hasVideoLink(String t) { return Saver.hasVideoLink(t); }
  public static String post(String addr, String key, String text, String via) { return Saver.post(addr, key, text, via); }
  /** {status, message} of one request with the given time limits. */
  public static Object[] send(String addr, String key, String text, String via, int connectMs, int readMs) { Outbox.Result r = Saver.send(addr, key, text, via, connectMs, readMs); return new Object[] { r.status, r.message, r.retryLater() }; }
  public static final class Box {
    private final Outbox box; private final String[] cell = { "[]" };
    public Box() { box = new Outbox(new Outbox.Store() { public String read() { return cell[0]; } public void write(String v) { cell[0] = v; } }); }
    public int add(String text) { return box.add(text, "android", System.currentTimeMillis()); }
    public int size() { return box.size(); }
    /** Sends everything successfully, running `during` in the middle of the first send. */
    public int[] flushWhile(final Runnable during) {
      Outbox.Summary s = box.flush(new Outbox.Sender() { public Outbox.Result send(String t, String v) { during.run(); return new Outbox.Result(200, "Saved"); } });
      return new int[] { s.sent, s.left, s.refused.size() };
    }
    /** answers: one status per send, in order; returns {sent, left, refused count}. */
    public int[] flush(final int[] answers) {
      final int[] n = { 0 };
      Outbox.Summary s = box.flush(new Outbox.Sender() { public Outbox.Result send(String t, String v) { int st = answers[Math.min(n[0]++, answers.length - 1)]; return new Outbox.Result(st, st == 200 ? "Saved to the Inbox in Made Up" : "refused " + st); } });
      return new int[] { s.sent, s.left, s.refused.size() };
    }
  }
  public static String[] acceptConfig(String json, String builtInUrl) { return Connection.accept(json, builtInUrl); }
  public static String[] fetchConfig(String configUrl, String builtInUrl, int timeoutMs) { return Connection.fetch(configUrl, builtInUrl, timeoutMs); }
  public static boolean hasBuiltIn(String u, String c) { return Connection.hasBuiltIn(u, c); }
  public static String saveAddress(String u) { return Connection.saveAddress(u); }
  public static String linkOf(String t) { return Recent.linkOf(t); }
  public static String statusOf(int status, String message) { return Recent.statusOf(new Outbox.Result(status, message)); }
  public static String ago(long then, long now) { return Recent.ago(then, now); }
  public static String shortLink(String l) { return Recent.shortLink(l); }
  public static String label(String s) { return Recent.label(s); }
  /** {status, message} of one request carrying a note. */
  public static Object[] sendNote(String addr, String key, String text, String note, int connectMs, int readMs) { Outbox.Result r = Saver.send(addr, key, text, "android", note, connectMs, readMs); return new Object[] { r.status, r.message }; }
  /** {status, message} of a "whose key is this?" request. */
  public static Object[] whoami(String addr, String key, int connectMs, int readMs) { Outbox.Result r = Saver.whoami(addr, key, connectMs, readMs); return new Object[] { r.status, r.message }; }
  public static final class RecentBox {
    private final String[] cell = { "[]" };
    private final Recent r = new Recent(new Recent.Store() { public String read() { return cell[0]; } public void write(String v) { cell[0] = v; } });
    public void add(String text, String status, String message, long at) { r.add(text, status, message, at); }
    public void update(String text, String status, String message) { r.update(text, status, message); }
    public int size() { return r.list().size(); }
    public String first() { return r.list().get(0).link; }
    public String statusOf(String link) { for (Recent.Item i : r.list()) if (i.link.equals(link)) return i.status; return null; }
    public void clear() { r.clear(); }
  }
}
