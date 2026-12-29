package app.videolibrary.saver;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Which shared links can be downloaded: TikTok's and Instagram's. Only their own pages are ever opened for it. */
final class VideoLink {
  private static final Pattern URL = Pattern.compile("https?://[^\\s\"'<>]+", Pattern.CASE_INSENSITIVE);
  private static final Pattern HOST = Pattern.compile("^https://([a-z0-9-]+\\.)*(tiktok|instagram)\\.com([/?#].*)?$", Pattern.CASE_INSENSITIVE);
  private static final Pattern YOUTUBE = Pattern.compile("^https?://([a-z0-9-]+\\.)*(youtube\\.com|youtu\\.be)([/?#].*)?$", Pattern.CASE_INSENSITIVE);
  private VideoLink() {}

  static boolean ownPage(String url) { return url != null && HOST.matcher(url).matches(); }
  /** The first TikTok or Instagram address in a shared text, or null. */
  static String find(String text) {
    Matcher m = URL.matcher(text == null ? "" : text);
    while (m.find()) { String u = m.group().replaceFirst("(?i)^http:", "https:"); if (ownPage(u)) return u; }
    return null;
  }
  static boolean youtube(String text) {
    Matcher m = URL.matcher(text == null ? "" : text);
    while (m.find()) if (YOUTUBE.matcher(m.group()).matches()) return true;
    return false;
  }
  /** A name safe on every system, always ending in .mp4 (it comes from a web page). */
  static String fileName(String raw) {
    String s = (raw == null ? "" : raw).replaceAll("(?i)\\.mp4$", "").replaceAll("[\\p{Cntrl}/\\\\:*?\"<>|]+", " ").replaceAll("\\s+", " ").replaceAll("^[. ]+|[. ]+$", "");
    if (s.length() > 110) s = s.substring(0, 110).trim();
    return (s.isEmpty() ? "video" : s) + ".mp4";
  }
  /** The creator's folder, or "" when the name isn't a plain handle. */
  static String folder(String handle) { return handle != null && handle.matches("[A-Za-z0-9_][A-Za-z0-9._]{0,40}") ? "@" + handle.replaceAll("\\.+$", "") : ""; }
}
