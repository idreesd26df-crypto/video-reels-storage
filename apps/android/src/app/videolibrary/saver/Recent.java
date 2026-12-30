package app.videolibrary.saver;

import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * The last saves made on this phone and how each went (saved, already there, waiting for a connection, refused),
 * shown on the app's main screen. Plain Java over a small string store, so it runs in tests on a normal JVM.
 */
final class Recent {
  interface Store { String read(); void write(String value); }

  static final int MAX = 20;
  static final String SAVED = "saved", EXISTS = "exists", WAITING = "waiting", REFUSED = "refused";
  private static final Object LOCK = new Object();
  private static final Pattern LINK = Pattern.compile("https?://[^\\s<>\"'`]+", Pattern.CASE_INSENSITIVE);

  static final class Item {
    final String link, status, message; final long at;
    Item(String link, String status, String message, long at) { this.link = link; this.status = status; this.message = message; this.at = at; }
  }

  private final Store store;
  Recent(Store store) { this.store = store; }

  /** The first web link in shared text ("Look at this! https://vm.tiktok.com/x/"), without trailing punctuation; else the text itself, cut short. */
  static String linkOf(String text) {
    if (text == null) return "";
    Matcher m = LINK.matcher(text);
    if (m.find()) return m.group().replaceAll("[),.;!?]+$", "");
    String t = text.trim();
    return t.length() > 120 ? t.substring(0, 120) : t;
  }

  /** What became of a save, from the server's answer: 2xx is saved (or already there), retry-later is waiting, the rest refused. */
  static String statusOf(Outbox.Result r) {
    if (r.retryLater()) return WAITING;
    if (r.sent()) return r.message != null && r.message.startsWith("Already in") ? EXISTS : SAVED;
    return REFUSED;
  }

  private JSONArray load() {
    try { String s = store.read(); return s == null || s.isEmpty() ? new JSONArray() : new JSONArray(s); } catch (Exception e) { return new JSONArray(); }
  }

  /** Records a save; the same link again replaces its older entry (newest first, at most MAX kept). */
  void add(String text, String status, String message, long now) {
    synchronized (LOCK) {
      String link = linkOf(text);
      if (link.isEmpty()) return;
      JSONArray a = load(), out = new JSONArray();
      try {
        JSONObject e = new JSONObject();
        e.put("link", link); e.put("status", status); e.put("message", message == null ? "" : (message.length() > 200 ? message.substring(0, 200) : message)); e.put("at", now);
        out.put(e);
        for (int i = 0; i < a.length() && out.length() < MAX; i++) {
          JSONObject o = a.optJSONObject(i);
          if (o != null && !link.equals(o.optString("link"))) out.put(o);
        }
      } catch (Exception ignored) { return; }
      store.write(out.toString());
    }
  }

  /** A save kept for later went out (or was refused): its entry shows the new state. */
  void update(String text, String status, String message) {
    synchronized (LOCK) {
      String link = linkOf(text);
      JSONArray a = load();
      boolean changed = false;
      for (int i = 0; i < a.length(); i++) {
        JSONObject o = a.optJSONObject(i);
        if (o == null || !link.equals(o.optString("link"))) continue;
        try { o.put("status", status); o.put("message", message == null ? "" : message); changed = true; } catch (Exception ignored) { }
      }
      if (changed) store.write(a.toString());
    }
  }

  List<Item> list() {
    synchronized (LOCK) {
      JSONArray a = load();
      List<Item> out = new ArrayList<Item>();
      for (int i = 0; i < a.length(); i++) {
        JSONObject o = a.optJSONObject(i);
        if (o != null) out.add(new Item(o.optString("link"), o.optString("status", SAVED), o.optString("message"), o.optLong("at")));
      }
      return out;
    }
  }

  void clear() { synchronized (LOCK) { store.write("[]"); } }

  /** Short words for the list: "Saved", "Already saved", "Waiting to send", "Not saved". */
  static String label(String status) {
    if (WAITING.equals(status)) return "Waiting to send";
    if (REFUSED.equals(status)) return "Not saved";
    if (EXISTS.equals(status)) return "Already saved";
    return "Saved";
  }

  /** "just now", "5 min ago", "3 h ago", "2 d ago". */
  static String ago(long then, long now) {
    long s = Math.max(0, (now - then) / 1000);
    if (s < 60) return "just now";
    if (s < 3600) return (s / 60) + " min ago";
    if (s < 86400) return (s / 3600) + " h ago";
    return (s / 86400) + " d ago";
  }

  /** The link as the list shows it: no https://www., at most 60 characters. */
  static String shortLink(String link) {
    String t = link.replaceFirst("^https?://(www\\.|m\\.)?", "");
    return t.length() > 60 ? t.substring(0, 59) + "…" : t;
  }
}
