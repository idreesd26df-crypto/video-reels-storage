import app.videolibrary.saver.HelperAccess;
import java.util.Arrays;

/** 0.13.0: auto scroll's times and which links the phone downloads (made-up links). */
public class HelperCheck {
  public static void main(String[] a) {
    check(HelperAccess.times("2, 4, 5 3").toString().equals("[2, 4, 5, 3]"), "a typed list of times");
    check(HelperAccess.times("0, 99, 100000").toString().equals("[1, 60, 60]"), "times stay between 1 and 60 seconds");
    check(HelperAccess.times("soon").toString().equals("[2, 4, 5, 3]"), "nothing usable gives the default");
    check(HelperAccess.times("1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1").size() == 20, "20 times at most");
    check(Arrays.equals(HelperAccess.waits("2,4,5", false, 7), new int[] { 2, 4, 5, 2, 4, 5, 2 }), "the same order again");
    int[] w = HelperAccess.waits("1,2,3,4,5,6", true, 12), x = Arrays.copyOfRange(w, 0, 6), y = Arrays.copyOfRange(w, 6, 12);
    boolean mixed = !Arrays.equals(x, y); Arrays.sort(x); Arrays.sort(y);
    check(mixed && Arrays.equals(x, y) && x[0] == 1 && x[5] == 6, "mixed: every time once a round, in a new order");
    check(HelperAccess.limit("") == 0 && HelperAccess.limit("15") == 15 && HelperAccess.limit("99999") == 1000, "stop after so many videos");
    check("https://vm.tiktok.com/ZMmadeup1/".equals(HelperAccess.link("Look https://vm.tiktok.com/ZMmadeup1/ nice")), "a TikTok short link");
    check("https://www.instagram.com/reel/Cmadeup123/?igsh=x".equals(HelperAccess.link("http://www.instagram.com/reel/Cmadeup123/?igsh=x")), "an Instagram link, always over https");
    check("https://xhslink.com/a/MadeUp1".equals(HelperAccess.link("\u4e00\u76cf\u706fhttp://xhslink.com/a/MadeUp1\uff0c\u590d\u5236")), "a link with Chinese text right after it");
    check(HelperAccess.link("https://youtu.be/abcdefghijk") == null && HelperAccess.youtube("https://youtu.be/abcdefghijk"), "YouTube is told apart");
    check(!HelperAccess.ownPage("https://tiktok.com.example.net/x") && !HelperAccess.ownPage("https://nottiktok.com/x") && !HelperAccess.ownPage("https://a@example.com/tiktok.com"), "look-alike sites are never opened");
    check(!HelperAccess.ownPage("intent://www.tiktok.com/x") && !HelperAccess.ownPage("https://example.com/#https://www.tiktok.com/"), "nor app links or other sites");
    check(HelperAccess.fileName("a/b\\c:..mp4").equals("a b c.mp4") && HelperAccess.fileName("../..").equals("video.mp4"), "a safe file name: " + HelperAccess.fileName("a/b\\c:..mp4"));
    check(HelperAccess.folder("made.up.kitchen").equals("@made.up.kitchen") && HelperAccess.folder("../x").equals("x") && HelperAccess.folder("made/up \u5c0f\u738b!").equals("made up \u5c0f\u738b") && HelperAccess.folder("..").isEmpty(), "a safe folder");
    System.out.println("ANDROID HELPER CHECKS PASSED");
  }
  static void check(boolean ok, String what) { if (!ok) throw new AssertionError("FAIL: " + what); System.out.println("PASS: " + what); }
}
