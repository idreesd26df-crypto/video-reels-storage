package app.videolibrary.saver;

import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;
import java.util.regex.Pattern;

/** The apps and sites this app knows. The library's server knows the same ones (supabase/functions/_shared/links.ts). */
final class Sites {
  /** Named in messages. */
  static final String NAMES = "TikTok, Instagram, YouTube, Douyin, Kuaishou, RedNote, Bilibili, Weibo, Facebook, X, Pinterest, Snapchat or Likee";

  /** The floating icon shows over these apps. */
  static final Set<String> APPS = new HashSet<String>(Arrays.asList(
      "com.zhiliaoapp.musically", "com.ss.android.ugc.trill", "com.zhiliaoapp.musically.go", "com.instagram.android", "com.instagram.lite", "com.google.android.youtube",
      "com.ss.android.ugc.aweme", "com.ss.android.ugc.aweme.lite", "com.smile.gifmaker", "com.kuaishou.nebula", "com.kwai.video", "com.kwai.bulldog", "com.xingin.xhs",
      "tv.danmaku.bili", "com.bilibili.app.in", "com.bstar.intl", "com.sina.weibo", "com.weico.international", "com.facebook.katana", "com.facebook.lite", "com.twitter.android", "com.pinterest", "com.snapchat.android", "video.like"));

  private static final String SHARED = "tiktok\\.com|instagram\\.com|douyin\\.com|iesdouyin\\.com|kuaishou\\.com|gifshow\\.com|chenzhongtech\\.com|kwai\\.com|kwai\\.app|kwai-video\\.com|kw\\.ai"
      + "|xiaohongshu\\.com|rednote\\.com|xhslink\\.com|bilibili\\.com|bilibili\\.tv|b23\\.tv|bili\\.im|weibo\\.com|weibo\\.cn|t\\.cn|facebook\\.com|fb\\.watch|fb\\.com|x\\.com|twitter\\.com|t\\.co"
      + "|pinterest\\.(?:com|[a-z]{2}|co\\.[a-z]{2}|com\\.[a-z]{2})|pin\\.it|snapchat\\.com|likee\\.video|likee\\.com";
  private static Pattern host(String names, String scheme) { return Pattern.compile(scheme + "://(?:[a-z0-9-]+\\.)*(?:" + names + ")(?:[/?#:]|$)", Pattern.CASE_INSENSITIVE); }
  /** A link the library may be able to save (it checks the rest). */
  static final Pattern SAVED = host(SHARED + "|youtube\\.com|youtu\\.be", "https?");
  /** Pages Download may open: the video's own page on its own site. */
  static final Pattern OPENED = host(SHARED, "https");
  static final Pattern YOUTUBE = host("youtube\\.com|youtu\\.be", "https?");

  private Sites() {}
}
