package app.videolibrary.saver;

/** Opens the app's own rules to HelperCheck. */
public class HelperAccess {
  public static java.util.List<Integer> times(String t) { return Pace.parse(t); }
  public static int limit(String t) { return Pace.limit(t); }
  public static int[] waits(String t, boolean shuffle, int n) {
    Pace p = new Pace(t, shuffle, new java.util.Random(7)); int[] out = new int[n];
    for (int i = 0; i < n; i++) out[i] = p.next();
    return out;
  }
  public static String link(String t) { return VideoLink.find(t); }
  public static boolean youtube(String t) { return VideoLink.youtube(t); }
  public static boolean ownPage(String t) { return VideoLink.ownPage(t); }
  public static String fileName(String t) { return VideoLink.fileName(t); }
  public static String folder(String t) { return VideoLink.folder(t); }
}
