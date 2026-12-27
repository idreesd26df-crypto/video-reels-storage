import app.videolibrary.saver.SaverAccess;

/** The Android app's "Recent saves" list and share-card words, on a normal JVM (made-up links only). */
public class RecentCheck {
  public static void main(String[] a) throws Exception {
    check(SaverAccess.linkOf("Look at this! https://vm.tiktok.com/ZMmadeup1/.").equals("https://vm.tiktok.com/ZMmadeup1/"), "finds the link in shared text, without trailing punctuation");
    check(SaverAccess.linkOf("no link here").equals("no link here"), "keeps text with no link as it is");
    check(SaverAccess.statusOf(200, "Saved to the Inbox in Made Up").equals("saved"), "2xx is saved");
    check(SaverAccess.statusOf(200, "Already in Made Up, saved by Sam").equals("exists"), "already there is its own status");
    check(SaverAccess.statusOf(0, "No connection.").equals("waiting") && SaverAccess.statusOf(503, "busy").equals("waiting"), "offline and busy are waiting");
    check(SaverAccess.statusOf(400, "not a video link").equals("refused"), "a refusal is refused");
    SaverAccess.RecentBox r = new SaverAccess.RecentBox();
    r.add("https://youtu.be/aaaaaaaaaaa", "waiting", "No connection", 1000);
    r.add("Look https://www.tiktok.com/@madeup/video/7300000000000000001", "saved", "Saved", 2000);
    check(r.size() == 2 && r.first().startsWith("https://www.tiktok.com"), "newest first");
    r.add("https://youtu.be/aaaaaaaaaaa", "waiting", "No connection", 3000);
    check(r.size() == 2 && r.first().equals("https://youtu.be/aaaaaaaaaaa"), "the same link again moves to the top, once");
    r.update("https://youtu.be/aaaaaaaaaaa", "saved", "Saved to the Inbox in Made Up");
    check(r.statusOf("https://youtu.be/aaaaaaaaaaa").equals("saved"), "a save sent later shows as saved");
    for (int i = 0; i < 30; i++) r.add("https://youtu.be/b" + String.format("%010d", i), "saved", "Saved", 4000 + i);
    check(r.size() == 20, "keeps the last 20");
    r.clear();
    check(r.size() == 0, "Clear empties the list");
    check(SaverAccess.ago(0, 30_000).equals("just now") && SaverAccess.ago(0, 5 * 60_000).equals("5 min ago") && SaverAccess.ago(0, 3 * 3600_000L).equals("3 h ago") && SaverAccess.ago(0, 2 * 86400_000L).equals("2 d ago"), "time words");
    check(SaverAccess.shortLink("https://www.youtube.com/watch?v=abcdefghijk").equals("youtube.com/watch?v=abcdefghijk"), "short link drops https://www.");
    check(SaverAccess.label("waiting").equals("Waiting to send") && SaverAccess.label("exists").equals("Already saved"), "status words");
    System.out.println("ANDROID RECENT CHECKS PASSED");
  }
  static void check(boolean ok, String what) { if (!ok) { System.out.println("FAIL: " + what); System.exit(1); } System.out.println("PASS: " + what); }
}
