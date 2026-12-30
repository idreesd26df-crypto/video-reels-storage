package app.videolibrary.saver;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Random;

/** Auto scroll's waits: your own list of seconds, one for each video, then the same order again or mixed anew. Same rules as the extension. */
final class Pace {
  static final int MAX_WAIT = 60, MAX_TIMES = 20, MAX_LIMIT = 1000;
  static final String DEFAULT = "2, 4, 5, 3";
  private final List<Integer> times;
  private final boolean shuffle;
  private final Random random;
  private List<Integer> round = new ArrayList<Integer>();

  Pace(String typed, boolean shuffle, Random random) { times = parse(typed); this.shuffle = shuffle; this.random = random; }

  /** "2, 4, 5 3" as seconds (1 to 60, 20 at most); the default when nothing usable is typed. */
  static List<Integer> parse(String typed) {
    List<Integer> out = new ArrayList<Integer>();
    for (String s : (typed == null ? "" : typed).split("[^0-9]+")) {
      if (s.isEmpty() || out.size() >= MAX_TIMES) continue;
      out.add(s.length() > 3 ? MAX_WAIT : Math.max(1, Math.min(MAX_WAIT, Integer.parseInt(s))));
    }
    return out.isEmpty() ? parse(DEFAULT) : out;
  }
  static String text(List<Integer> times) { String s = times.toString(); return s.substring(1, s.length() - 1); }

  /** Videos after which it stops by itself; 0 goes on until you stop it. */
  static int limit(String typed) {
    String d = typed == null ? "" : typed.trim();
    return !d.matches("[0-9]{1,9}") ? 0 : Math.min(MAX_LIMIT, Integer.parseInt(d));
  }

  int next() {
    if (round.isEmpty()) { round = new ArrayList<Integer>(times); if (shuffle) Collections.shuffle(round, random); }
    return round.remove(0);
  }
}
