package app.videolibrary.saver;

import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.security.KeyStore;
import java.util.Arrays;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * The save key, locked with a key that lives in the phone's own Android Keystore and can't be copied off it. A phone
 * whose Keystore doesn't answer keeps it in the app's private storage, as versions before 0.19.0 did.
 */
final class KeyBox {
  private static final String NAME = "save-key", LOCKED = "k1:";

  static String get(SharedPreferences p) {
    String v = p.getString("key", "");
    if (!v.startsWith(LOCKED)) return v;
    try {
      byte[] b = Base64.decode(v.substring(LOCKED.length()), Base64.NO_WRAP);
      Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
      c.init(Cipher.DECRYPT_MODE, phoneKey(), new GCMParameterSpec(128, b, 0, 12));
      return new String(c.doFinal(b, 12, b.length - 12), "UTF-8");
    } catch (Exception e) { return ""; } // as if disconnected: one tap connects again
  }

  /** Keeps a key; whose it was before is forgotten. */
  static void set(SharedPreferences p, String key) { p.edit().putString("key", lock(key)).remove("account").apply(); }

  /** A key kept by an older version is locked now. */
  static void lockOld(SharedPreferences p) { String v = p.getString("key", ""); if (v.startsWith("vlk_")) p.edit().putString("key", lock(v)).apply(); }

  private static String lock(String key) {
    try {
      Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
      c.init(Cipher.ENCRYPT_MODE, phoneKey());
      byte[] iv = c.getIV(), text = c.doFinal(key.getBytes("UTF-8")), all = Arrays.copyOf(iv, iv.length + text.length);
      System.arraycopy(text, 0, all, iv.length, text.length);
      return iv.length == 12 ? LOCKED + Base64.encodeToString(all, Base64.NO_WRAP) : key;
    } catch (Exception e) { return key; }
  }

  private static SecretKey phoneKey() throws Exception {
    KeyStore s = KeyStore.getInstance("AndroidKeyStore");
    s.load(null);
    SecretKey k = (SecretKey) s.getKey(NAME, null);
    if (k != null) return k;
    KeyGenerator g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
    g.init(new KeyGenParameterSpec.Builder(NAME, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
    return g.generateKey();
  }

  private KeyBox() {}
}
