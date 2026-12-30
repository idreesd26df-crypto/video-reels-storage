package app.videolibrary.saver;

import android.content.Context;
import android.content.SharedPreferences;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import org.json.JSONObject;

/**
 * Sends one shared or copied link to the library's quick-save function with the personal save key.
 * Every request has time limits (connect 8 s, answer 15 s). A save that can't go now is kept on the phone and sent
 * by itself when the connection is back (RetryJob), so nothing shared is lost.
 */
final class Saver {
  static final String PREFS = "saver";
  static final int CONNECT_MS = 8000;
  static final int READ_MS = 15000;
  static final String QUEUED = "No connection right now. Saved on this phone; it sends by itself when you're back online.";
  static final String SLOW = "The library is slow right now. Saved on this phone; it sends by itself in a moment.";

  static SharedPreferences prefs(Context c) { return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE); }

  static boolean configured(Context c) {
    SharedPreferences p = prefs(c);
    return validAddress(address(p)) && validKey(KeyBox.get(p));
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
  static String save(Context c, String text, String via) { return saveWithOutcome(c, text, via).message; }

  /** A save's answer and what became of it (Recent.SAVED, EXISTS, WAITING or REFUSED), so the share screen can offer "Add note". */
  static final class Outcome {
    final String status, message;
    Outcome(String status, String message) { this.status = status; this.message = message; }
    boolean inLibrary() { return Recent.SAVED.equals(status) || Recent.EXISTS.equals(status); }
  }

  /** True when the shared text holds a link of a site the library knows (the library checks the rest). */
  static boolean hasVideoLink(String text) { return text != null && Sites.SAVED.matcher(text).find(); }

  static final String NOT_A_VIDEO = "That isn't a video link the library knows, so nothing was saved. Share a video from " + Sites.NAMES + ".";

  static Outcome saveWithOutcome(Context c, String text, String via) {
    SharedPreferences p = prefs(c);
    String address = address(p), key = KeyBox.get(p);
    if (!validAddress(address) || !validKey(key)) return new Outcome(Recent.REFUSED, "Open Video Library Saver and press Connect this phone first.");
    if (text == null || text.trim().isEmpty()) return new Outcome(Recent.REFUSED, "Nothing to save. Copy or share a video link first.");
    // A web page, a product or plain text: say so now, instead of keeping it offline and refusing it later
    if (!hasVideoLink(text)) return new Outcome(Recent.REFUSED, NOT_A_VIDEO);
    Outbox.Result r = send(address, key, text, via, null, CONNECT_MS, READ_MS);
    long now = System.currentTimeMillis();
    if (r.retryLater()) {
      outbox(c).add(text, via, now);
      RetryJob.schedule(c);
      String m = r.status == 0 ? QUEUED : SLOW;
      recent(c).add(text, Recent.WAITING, m, now);
      return new Outcome(Recent.WAITING, m);
    }
    // The connection works: have Android send anything kept from earlier right away, without delaying this answer
    if (r.sent() && outbox(c).size() > 0) RetryJob.schedule(c);
    String status = Recent.statusOf(r);
    recent(c).add(text, status, r.message, now);
    return new Outcome(status, r.message);
  }

  /**
   * Adds a note to a video just saved: the same link sent again with the note. The library puts the note on the video
   * (under any note already there). Returns null when it's in, else why not. Runs on a background thread.
   */
  static String addNote(Context c, String text, String note) {
    SharedPreferences p = prefs(c);
    String address = address(p), key = KeyBox.get(p);
    if (!validAddress(address) || !validKey(key)) return "Open Video Library Saver and press Connect this phone first.";
    String n = note == null ? "" : note.trim();
    if (n.isEmpty()) return "Type a note first.";
    Outbox.Result r = send(address, key, text, "android", n, CONNECT_MS, READ_MS);
    if (r.sent()) return null;
    return r.status == 0 ? "No connection. Try again when you're online." : r.message;
  }

  /** Puts the creator of a shared video or profile on the Competitors list; `creator` and `name` when the video's own page named them. Never kept for later. */
  static Outbox.Result addCompetitor(Context c, String text, String creator, String name) {
    SharedPreferences p = prefs(c);
    String address = address(p), key = KeyBox.get(p);
    if (!validAddress(address) || !validKey(key)) return new Outbox.Result(400, "Open Video Library Saver and press Connect this phone first.");
    if (!hasVideoLink(text)) return new Outbox.Result(400, "That isn't a video or profile link the library knows. Share a creator's video or profile.");
    try {
      JSONObject body = new JSONObject();
      body.put("competitor", true);
      body.put("text", text.length() > 2000 ? text.substring(0, 2000) : text);
      if (creator != null) body.put("creator_url", creator);
      if (name != null) body.put("creator_name", name);
      Outbox.Result r = postBody(address, key, body, CONNECT_MS, READ_MS);
      return r.status == 0 ? new Outbox.Result(0, "No connection. Try again when you're online.") : r;
    } catch (Exception e) {
      return new Outbox.Result(0, "No connection. Try again when you're online.");
    }
  }

  static Recent recent(Context c) {
    final SharedPreferences p = prefs(c);
    return new Recent(new Recent.Store() {
      public String read() { return p.getString("recent", "[]"); }
      public void write(String v) { p.edit().putString("recent", v).apply(); }
    });
  }

  static Outbox outbox(Context c) {
    final SharedPreferences p = prefs(c);
    return new Outbox(new Outbox.Store() {
      public String read() { return p.getString("outbox", "[]"); }
      public void write(String v) { p.edit().putString("outbox", v).apply(); }
    });
  }

  /** Sends the saves kept on the phone. Runs on a background thread. */
  static Outbox.Summary flushQueued(Context c) {
    SharedPreferences p = prefs(c);
    final String address = address(p), key = KeyBox.get(p);
    Outbox box = outbox(c);
    final Recent recent = recent(c);
    if (!validAddress(address) || !validKey(key)) { Outbox.Summary s = new Outbox.Summary(); s.left = box.size(); return s; }
    return box.flush(new Outbox.Sender() {
      public Outbox.Result send(String text, String via) {
        Outbox.Result r = Saver.send(address, key, text, via, CONNECT_MS, READ_MS);
        if (!r.retryLater()) recent.update(text, Recent.statusOf(r), r.message); // the list shows it went (or why not)
        return r;
      }
    });
  }

  static String summaryText(Outbox.Summary s) {
    StringBuilder b = new StringBuilder();
    if (s.sent > 0) b.append(s.sent).append(s.sent == 1 ? " save made offline went to the library." : " saves made offline went to the library.");
    if (!s.refused.isEmpty()) b.append(b.length() > 0 ? " " : "").append(s.refused.size()).append(" couldn't be saved: ").append(s.refused.get(0));
    return b.toString();
  }

  /** The request itself, without the checks above (tests call it against a local server). Returns the server's one-line answer. */
  static String post(String address, String key, String text, String via) {
    Outbox.Result r = send(address, key, text, via, CONNECT_MS, READ_MS);
    return r.status == 0 ? "No connection. Try again when you're online." : r.message;
  }

  /** One request with time limits. status 0 = no answer (offline or timed out). */
  static Outbox.Result send(String address, String key, String text, String via, int connectMs, int readMs) {
    return send(address, key, text, via, null, connectMs, readMs);
  }

  /** The same, with a note for the video (null for none). */
  static Outbox.Result send(String address, String key, String text, String via, String notes, int connectMs, int readMs) {
    try {
      JSONObject body = new JSONObject();
      body.put("text", text.length() > 2000 ? text.substring(0, 2000) : text);
      body.put("saved_via", via);
      if (notes != null && !notes.trim().isEmpty()) body.put("notes", notes.trim().length() > 5000 ? notes.trim().substring(0, 5000) : notes.trim());
      return postBody(address, key, body, connectMs, readMs);
    } catch (Exception e) {
      return new Outbox.Result(0, "No connection.");
    }
  }

  /**
   * Asks the library whose save key this is ("Connected as Alex Demo (a•••@example.com) · saves go to viral").
   * status 401 means the key was cancelled or mistyped. Runs on a background thread.
   */
  static Outbox.Result whoami(String address, String key, int connectMs, int readMs) {
    try {
      JSONObject body = new JSONObject();
      body.put("whoami", true);
      return postBody(address, key, body, connectMs, readMs);
    } catch (Exception e) {
      return new Outbox.Result(0, "No connection.");
    }
  }

  /** "Connected as …" for the key saved on this phone, remembered so the screen shows it without a connection. */
  static Outbox.Result checkKey(Context c) {
    SharedPreferences p = prefs(c);
    String address = address(p), key = KeyBox.get(p);
    if (!validAddress(address) || !validKey(key)) return new Outbox.Result(400, "Connect this phone first.");
    Outbox.Result r = whoami(address, key, CONNECT_MS, READ_MS);
    if (r.sent() && r.message.startsWith("Connected as")) p.edit().putString("account", r.message).apply();
    else if (r.status == 401) p.edit().remove("account").apply();
    return r;
  }

  /** The remembered "Connected as …" line (KeyBox.set forgets it with the old key). */
  static String account(SharedPreferences p) { return KeyBox.get(p).isEmpty() ? "" : p.getString("account", ""); }

  /** Cancels a key made by "Connect this phone" in the library itself, so no copy of it works any more. Runs on a background thread. */
  static boolean cancelKey(String address, String key) {
    try { return postBody(address, key, new JSONObject().put("disconnect", true), CONNECT_MS, READ_MS).sent(); }
    catch (Exception e) { return false; }
  }

  /**
   * Takes the save key off this phone (to use another account's): the "Connected as" line, the saves still waiting to
   * send with it and the recent list go too, so nothing of the old account is sent with the next key.
   */
  static void removeKey(Context c) {
    prefs(c).edit().remove("key").remove("account").remove("byConnect").remove("outbox").remove("recent").apply();
  }

  /** POSTs a JSON body to the save address with the key, with time limits. status 0 = no answer (offline or timed out). */
  static Outbox.Result postBody(String address, String key, JSONObject body, int connectMs, int readMs) {
    HttpURLConnection conn = null;
    try {
      String target = address.contains("?") ? address : address + "?format=text";
      conn = (HttpURLConnection) new URL(target).openConnection();
      conn.setConnectTimeout(connectMs);
      conn.setReadTimeout(readMs);
      conn.setRequestMethod("POST");
      conn.setInstanceFollowRedirects(false);
      conn.setRequestProperty("Content-Type", "application/json");
      conn.setRequestProperty("x-save-key", key);
      conn.setDoOutput(true);
      OutputStream out = conn.getOutputStream();
      out.write(body.toString().getBytes("UTF-8"));
      out.close();
      int status = conn.getResponseCode();
      InputStream in = status >= 400 ? conn.getErrorStream() : conn.getInputStream();
      String answer = in == null ? "" : read(in);
      if (answer.length() > 300) answer = answer.substring(0, 300);
      if (answer.trim().isEmpty()) answer = status < 400 ? "Saved" : "Saving failed (" + status + ")";
      return new Outbox.Result(status, answer.trim());
    } catch (java.net.SocketTimeoutException e) {
      return new Outbox.Result(0, "The library took too long to answer.");
    } catch (Exception e) {
      return new Outbox.Result(0, "No connection.");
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
