import app.videolibrary.saver.SaverAccess;

/** v0.8: a shared web page, product or plain text is answered at once, never kept offline to be refused later (made-up links). */
public class LinkCheck {
  public static void main(String[] a) {
    check(SaverAccess.hasVideoLink("Look at this https://youtu.be/abcdefghijk?si=x"), "a YouTube share counts");
    check(SaverAccess.hasVideoLink("https://vm.tiktok.com/ZMmadeup1/"), "a TikTok short link counts");
    check(SaverAccess.hasVideoLink("https://www.instagram.com/reel/Cmadeup123/?igsh=x"), "an Instagram reel counts");
    check(SaverAccess.hasVideoLink("https://m.youtube.com/shorts/abcdefghijk"), "a phone YouTube link counts");
    for (String l : new String[] { "https://v.douyin.com/a1/", "https://v.kuaishou.com/a1", "http://xhslink.com/a/b1", "https://b23.tv/a1", "https://weibo.com/1/a1", "https://fb.watch/a1/", "https://x.com/made_up/status/1", "https://pin.it/a1", "https://www.pinterest.co.uk/pin/1/", "https://t.snapchat.com/a1", "https://l.likee.video/v/a1" })
      check(SaverAccess.hasVideoLink(l), l + " counts");
    check(!SaverAccess.hasVideoLink("https://notx.com/a/status/1") && !SaverAccess.hasVideoLink("https://x.com.example.net/a"), "look-alikes of the new sites do not");
    check(!SaverAccess.hasVideoLink("https://shop.example.com/products/blender"), "a shop page does not");
    check(!SaverAccess.hasVideoLink("https://notyoutube.com/watch?v=abcdefghijk"), "a look-alike site does not");
    check(!SaverAccess.hasVideoLink("https://youtube.com.example.net/watch?v=abcdefghijk"), "a look-alike address does not");
    check(!SaverAccess.hasVideoLink("just some words"), "plain text does not");
    check(!SaverAccess.hasVideoLink(null), "nothing does not");
    System.out.println("ANDROID LINK CHECKS PASSED");
  }
  static void check(boolean ok, String what) { if (!ok) throw new AssertionError("FAIL: " + what); System.out.println("PASS: " + what); }
}
