package app.videolibrary.saver;

import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Saves that couldn't go out (no connection, the library slow or busy) wait here on the phone and are sent later.
 * Plain Java over a small string store, so the same code runs in tests on a normal JVM.
 */
final class Outbox {
  interface Store { String read(); void write(String value); }

  /** One answer from the save address. status 0 means the request never got an answer (offline, timed out). */
  static final class Result {
    final int status; final String message;
    Result(int status, String message) { this.status = status; this.message = message; }
    boolean sent() { return status >= 200 && status < 300; }
    /** Worth trying again later: no answer, the server busy or broken, or too many saves this hour. */
    boolean retryLater() { return status == 0 || status == 408 || status == 429 || status >= 500; }
  }

  interface Sender { Result send(String text, String via); }

  static final class Summary {
    int sent; int left; final List<String> refused = new ArrayList<String>();
  }

  static final int MAX = 100;
  /** One lock for every Outbox over the phone's store: a share and the retry job may run at the same time. */
  private static final Object LOCK = new Object();
  private final Store store;

  Outbox(Store store) { this.store = store; }

  private JSONArray load() {
    try { String s = store.read(); return s == null || s.isEmpty() ? new JSONArray() : new JSONArray(s); } catch (Exception e) { return new JSONArray(); }
  }

  int size() { synchronized (LOCK) { return load().length(); } }

  /** Keeps a save for later. The same text twice is kept once; at most MAX are kept (the oldest go first). */
  int add(String text, String via, long now) { synchronized (LOCK) { return addLocked(text, via, now); } }

  private int addLocked(String text, String via, long now) {
    JSONArray a = load();
    JSONArray out = new JSONArray();
    try {
      for (int i = 0; i < a.length(); i++) {
        JSONObject o = a.getJSONObject(i);
        if (!text.equals(o.optString("text"))) out.put(o);
      }
      JSONObject e = new JSONObject();
      e.put("text", text.length() > 2000 ? text.substring(0, 2000) : text);
      e.put("via", via);
      e.put("at", now);
      out.put(e);
      while (out.length() > MAX) out.remove(0);
    } catch (Exception ignored) { return a.length(); }
    store.write(out.toString());
    return out.length();
  }

  /**
   * Sends the waiting saves, oldest first. Stops at the first one that still can't go (keeps it and the rest);
   * drops the ones the server refused for good and reports why. The requests run outside the lock, so a new share
   * is never held up, and saves added meanwhile are kept.
   */
  Summary flush(Sender sender) {
    Summary s = new Summary();
    JSONArray snapshot;
    synchronized (LOCK) { snapshot = load(); }
    List<String> done = new ArrayList<String>();
    for (int i = 0; i < snapshot.length(); i++) {
      JSONObject o = snapshot.optJSONObject(i);
      if (o == null) continue;
      Result r = sender.send(o.optString("text"), o.optString("via", "android"));
      if (r.retryLater()) break;
      if (r.sent()) s.sent++; else s.refused.add(r.message);
      done.add(o.optString("text") + "\n" + o.optLong("at"));
    }
    synchronized (LOCK) {
      JSONArray now = load(), left = new JSONArray();
      for (int j = 0; j < now.length(); j++) {
        JSONObject o = now.optJSONObject(j);
        if (o != null && !done.contains(o.optString("text") + "\n" + o.optLong("at"))) left.put(o);
      }
      s.left = left.length();
      store.write(left.toString());
    }
    return s;
  }
}
