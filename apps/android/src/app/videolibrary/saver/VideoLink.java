package app.videolibrary.saver;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Which shared links can be downloaded: those of the sites in Sites, YouTube apart. Only their own pages are ever opened for it. */
final class VideoLink {
  /** Chinese text often follows a link without a space. */
  private static final Pattern URL = Pattern.compile("https?://[^\\s\"'<>\\u3000-\\u303f\\u4e00-\\u9fff\\uff00-\\uffef]+", Pattern.CASE_INSENSITIVE);
  private VideoLink() {}

  static boolean ownPage(String url) { return url != null && Sites.OPENED.matcher(url).lookingAt(); }
  /** The first address of a known site in a shared text, or null. */
  static String find(String text) {
    Matcher m = URL.matcher(text == null ? "" : text);
    while (m.find()) { String u = m.group().replaceFirst("(?i)^http:", "https:"); if (ownPage(u)) return u; }
    return null;
  }
  static boolean youtube(String text) {
    Matcher m = URL.matcher(text == null ? "" : text);
    while (m.find()) if (Sites.YOUTUBE.matcher(m.group()).lookingAt()) return true;
    return false;
  }
  /** A name safe on every system, always ending in .mp4 (it comes from a web page). */
  static String fileName(String raw) {
    String s = (raw == null ? "" : raw).replaceAll("(?i)\\.mp4$", "").replaceAll("[\\p{Cntrl}/\\\\:*?\"<>|]+", " ").replaceAll("\\s+", " ").replaceAll("^[. ]+|[. ]+$", "");
    if (s.length() > 110) s = s.substring(0, 110).trim();
    return (s.isEmpty() ? "video" : s) + ".mp4";
  }
  /** The creator's folder: "@handle", else the name with only its letters, digits, spaces and -_ kept, or "". */
  static String folder(String who) {
    if (who == null) return "";
    if (who.matches("[A-Za-z0-9_][A-Za-z0-9._]{0,40}")) return "@" + who.replaceAll("\\.+$", "");
    String s = who.replaceAll("[^\\p{L}\\p{M}\\p{N} _-]+", " ").replaceAll("\\s+", " ").trim();
    return s.length() > 40 ? s.substring(0, s.offsetByCodePoints(0, s.codePointCount(0, 40))).trim() : s;
  }
}
