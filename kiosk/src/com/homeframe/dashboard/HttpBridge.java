package com.homeframe.dashboard;

import android.app.Activity;
import android.content.res.AssetManager;
import android.util.Log;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.URL;
import java.security.KeyStore;
import java.security.cert.CertificateException;
import java.security.cert.CertificateFactory;
import java.security.cert.X509Certificate;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLSocketFactory;
import javax.net.ssl.TrustManager;
import javax.net.ssl.TrustManagerFactory;
import javax.net.ssl.X509TrustManager;

/**
 * Lets the dashboard page download data over HTTPS from a short list of sites.
 *
 * Android 6 does not trust Let's Encrypt (used by weather.gov), so certificates are
 * checked against the system roots first, then against the ISRG roots bundled in
 * assets/certs. Full chain validation still applies; nothing is skipped.
 *
 * JS: NativeHttp.get(url, id) -> window.__httpDone(id, error, body)
 */
public class HttpBridge {
  private static final String[] HOSTS = {
      "api.weather.gov", "earthquake.usgs.gov", "www.republicservices.com", "calendar.google.com",
      "api.open-meteo.com", "air-quality-api.open-meteo.com", "api.nytimes.com", "rss.nytimes.com"
  };
  private final Activity activity;
  private final WebView web;
  private final ExecutorService pool = Executors.newFixedThreadPool(3);
  private SSLSocketFactory socketFactory;

  HttpBridge(Activity activity, WebView web) {
    this.activity = activity;
    this.web = web;
    try {
      socketFactory = buildSocketFactory(activity.getAssets());
    } catch (Exception e) {
      Log.e(MainActivity.TAG, "Could not load bundled certificates", e);
    }
  }

  private static X509TrustManager trustManagerFor(KeyStore ks) throws Exception {
    TrustManagerFactory tmf = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm());
    tmf.init(ks);
    for (TrustManager tm : tmf.getTrustManagers()) {
      if (tm instanceof X509TrustManager) return (X509TrustManager) tm;
    }
    throw new IllegalStateException("no X509TrustManager");
  }

  private static SSLSocketFactory buildSocketFactory(AssetManager assets) throws Exception {
    final X509TrustManager system = trustManagerFor(null);
    KeyStore ks = KeyStore.getInstance(KeyStore.getDefaultType());
    ks.load(null, null);
    CertificateFactory cf = CertificateFactory.getInstance("X.509");
    for (String name : assets.list("certs")) {
      InputStream in = assets.open("certs/" + name);
      try {
        ks.setCertificateEntry(name, cf.generateCertificate(in));
      } finally {
        in.close();
      }
    }
    final X509TrustManager extra = trustManagerFor(ks);
    X509TrustManager both = new X509TrustManager() {
      public void checkClientTrusted(X509Certificate[] chain, String authType) throws CertificateException {
        system.checkClientTrusted(chain, authType);
      }
      public void checkServerTrusted(X509Certificate[] chain, String authType) throws CertificateException {
        try {
          system.checkServerTrusted(chain, authType);
        } catch (CertificateException e) {
          extra.checkServerTrusted(chain, authType);
        }
      }
      public X509Certificate[] getAcceptedIssuers() {
        X509Certificate[] a = system.getAcceptedIssuers(), b = extra.getAcceptedIssuers();
        X509Certificate[] out = new X509Certificate[a.length + b.length];
        System.arraycopy(a, 0, out, 0, a.length);
        System.arraycopy(b, 0, out, a.length, b.length);
        return out;
      }
    };
    SSLContext ctx = SSLContext.getInstance("TLS");
    ctx.init(null, new TrustManager[] {both}, null);
    return ctx.getSocketFactory();
  }

  private static boolean allowed(URL u) {
    if (!"https".equals(u.getProtocol())) return false;
    for (String h : HOSTS) {
      if (h.equalsIgnoreCase(u.getHost())) return true;
    }
    return false;
  }

  private String fetch(String address) throws Exception {
    URL url = new URL(address);
    if (!allowed(url)) throw new SecurityException("host not allowed: " + url.getHost());
    HttpsURLConnection c = (HttpsURLConnection) url.openConnection();
    if (socketFactory != null) c.setSSLSocketFactory(socketFactory);
    c.setConnectTimeout(20000);
    c.setReadTimeout(30000);
    c.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 6.0.1) HomeDashboard/1.0");
    c.setRequestProperty("Accept", "*/*");
    try {
      int code = c.getResponseCode();
      if (!allowed(c.getURL())) throw new SecurityException("redirected to " + c.getURL().getHost());
      if (code < 200 || code >= 300) throw new Exception("HTTP " + code);
      InputStream in = c.getInputStream();
      ByteArrayOutputStream out = new ByteArrayOutputStream();
      byte[] buf = new byte[16384];
      int n;
      while ((n = in.read(buf)) > 0) {
        out.write(buf, 0, n);
        if (out.size() > 8 * 1024 * 1024) throw new Exception("response too large");
      }
      in.close();
      return out.toString("UTF-8");
    } finally {
      c.disconnect();
    }
  }

  @JavascriptInterface
  public void get(final String url, final int id) {
    pool.execute(new Runnable() {
      public void run() {
        String err = "", body = null;
        try {
          body = fetch(url);
        } catch (Exception e) {
          err = e.toString();
          Log.w(MainActivity.TAG, "GET failed " + url + ": " + err);
        }
        // JSON allows U+2028/U+2029 inside strings but old JavaScript does not, so escape them.
        final String js = ("window.__httpDone && window.__httpDone(" + id + "," + JSONObject.quote(err) + ","
            + (body == null ? "null" : JSONObject.quote(body)) + ")")
            .replace("\u2028", "\\u2028").replace("\u2029", "\\u2029");
        activity.runOnUiThread(new Runnable() {
          public void run() { web.evaluateJavascript(js, null); }
        });
      }
    });
  }
}
