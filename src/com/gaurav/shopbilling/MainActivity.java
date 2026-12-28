package com.gaurav.shopbilling;

import android.Manifest;
import android.app.Activity;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;

/**
 * Shop Billing: offline WebView app.
 * Assets https://appassets.local/ par serve hote hain taaki camera
 * (getUserMedia) aur localStorage dono sahi chalein. Internet permission nahi hai.
 */
public class MainActivity extends Activity {

    private static final String ORIGIN_HOST = "appassets.local";
    private static final int REQ_CAMERA = 1001;
    private static final int REQ_STORAGE = 1002;
    private static final int REQ_FILE_CHOOSER = 1003;

    private WebView webView;
    private PermissionRequest pendingPermission;
    private ValueCallback<Uri[]> fileChooserCallback;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        webView = new WebView(this);
        setContentView(webView);

        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);          // localStorage = data save
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setBuiltInZoomControls(false);
        s.setSupportZoom(false);
        s.setTextZoom(100);

        webView.addJavascriptInterface(new Bridge(), "Android");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (url != null && ORIGIN_HOST.equals(url.getHost())) {
                    String path = url.getPath();
                    if (path == null || path.equals("/")) path = "/index.html";
                    String assetPath = path.startsWith("/") ? path.substring(1) : path;
                    // Path traversal rokna
                    if (assetPath.contains("..")) {
                        return new WebResourceResponse("text/plain", "utf-8", null);
                    }
                    try {
                        InputStream in = getAssets().open(assetPath);
                        return new WebResourceResponse(mimeFor(assetPath), "utf-8", in);
                    } catch (Exception e) {
                        return new WebResourceResponse("text/plain", "utf-8", null);
                    }
                }
                // Bahar ki koi request nahi jaayegi (offline app)
                return new WebResourceResponse("text/plain", "utf-8", null);
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(new Runnable() {
                    @Override public void run() {
                        boolean wantsCamera = false;
                        for (String r : request.getResources()) {
                            if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r)) wantsCamera = true;
                        }
                        if (!wantsCamera) { request.deny(); return; }
                        if (checkSelfPermission(Manifest.permission.CAMERA)
                                == PackageManager.PERMISSION_GRANTED) {
                            request.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
                        } else {
                            pendingPermission = request;
                            requestPermissions(new String[]{Manifest.permission.CAMERA}, REQ_CAMERA);
                        }
                    }
                });
            }

            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                             FileChooserParams params) {
                if (fileChooserCallback != null) fileChooserCallback.onReceiveValue(null);
                fileChooserCallback = callback;
                Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                String[] types = params.getAcceptTypes();
                if (types != null && types.length > 0 && types[0] != null && !types[0].isEmpty()) {
                    intent.setType(types[0]);
                    if (types.length > 1) intent.putExtra(Intent.EXTRA_MIME_TYPES, types);
                } else {
                    intent.setType("*/*");
                }
                try {
                    startActivityForResult(Intent.createChooser(intent, "File chuno"), REQ_FILE_CHOOSER);
                    return true;
                } catch (Exception e) {
                    fileChooserCallback = null;
                    return false;
                }
            }
        });

        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState);
        } else {
            webView.loadUrl("https://" + ORIGIN_HOST + "/index.html");
        }
    }

    private String mimeFor(String path) {
        String p = path.toLowerCase();
        if (p.endsWith(".html")) return "text/html";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".js")) return "application/javascript";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".jpg") || p.endsWith(".jpeg")) return "image/jpeg";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".json")) return "application/json";
        return "application/octet-stream";
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        webView.saveState(outState);
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_CAMERA && pendingPermission != null) {
            if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
                pendingPermission.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
            } else {
                pendingPermission.deny();
                toast("Camera permission nahi mili. Barcode number type karke bhi bill ban sakta hai.");
            }
            pendingPermission = null;
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_FILE_CHOOSER && fileChooserCallback != null) {
            Uri[] result = null;
            if (resultCode == RESULT_OK && data != null && data.getData() != null) {
                result = new Uri[]{data.getData()};
            }
            fileChooserCallback.onReceiveValue(result);
            fileChooserCallback = null;
        }
    }

    @Override
    public void onBackPressed() {
        // Pehle khula modal band karo / Home par jao, warna app band
        webView.evaluateJavascript(
            "(function(){var m=document.querySelector('.modal:not(.hidden)');" +
            "if(m){m.classList.add('hidden');return 'modal';}" +
            "var home=document.getElementById('view-home');" +
            "if(home && !home.classList.contains('active')){" +
            "document.querySelector('[data-view=home]').click();return 'home';}" +
            "return 'exit';})()",
            new ValueCallback<String>() {
                @Override public void onReceiveValue(String value) {
                    if (value != null && value.contains("exit")) {
                        MainActivity.super.onBackPressed();
                    }
                }
            });
    }

    private void toast(final String msg) {
        runOnUiThread(new Runnable() {
            @Override public void run() {
                Toast.makeText(MainActivity.this, msg, Toast.LENGTH_LONG).show();
            }
        });
    }

    /** JS bridge: sirf 4 kaam - file save, share, print, camera permission. */
    public class Bridge {

        @JavascriptInterface
        public void requestCamera() {
            if (checkSelfPermission(Manifest.permission.CAMERA)
                    != PackageManager.PERMISSION_GRANTED) {
                runOnUiThread(new Runnable() {
                    @Override public void run() {
                        requestPermissions(new String[]{Manifest.permission.CAMERA}, REQ_CAMERA);
                    }
                });
            }
        }

        @JavascriptInterface
        public void shareText(String text) {
            if (text == null) return;
            final String t = text.length() > 10000 ? text.substring(0, 10000) : text;
            runOnUiThread(new Runnable() {
                @Override public void run() {
                    Intent intent = new Intent(Intent.ACTION_SEND);
                    intent.setType("text/plain");
                    intent.putExtra(Intent.EXTRA_TEXT, t);
                    startActivity(Intent.createChooser(intent, "Bill share karo"));
                }
            });
        }

        @JavascriptInterface
        public void printPage() {
            runOnUiThread(new Runnable() {
                @Override public void run() {
                    PrintManager pm = (PrintManager) getSystemService(PRINT_SERVICE);
                    PrintDocumentAdapter adapter =
                            webView.createPrintDocumentAdapter("Shop Billing");
                    pm.print("Shop Billing", adapter,
                            new PrintAttributes.Builder().build());
                }
            });
        }

        @JavascriptInterface
        public void saveFile(String filename, String base64Data, String mime) {
            try {
                String safeName = sanitizeFilename(filename);
                byte[] bytes = Base64.decode(base64Data, Base64.DEFAULT);
                if (bytes.length > 50 * 1024 * 1024) { toast("File bahut badi hai"); return; }
                String safeMime = (mime != null && mime.matches("[a-zA-Z0-9.+-]+/[a-zA-Z0-9.+-]+"))
                        ? mime : "application/octet-stream";
                if (Build.VERSION.SDK_INT >= 29) {
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.Downloads.DISPLAY_NAME, safeName);
                    values.put(MediaStore.Downloads.MIME_TYPE, safeMime);
                    values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                    Uri uri = getContentResolver().insert(
                            MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    if (uri == null) throw new Exception("Downloads me file nahi bani");
                    OutputStream out = getContentResolver().openOutputStream(uri);
                    out.write(bytes);
                    out.close();
                } else {
                    if (checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE)
                            != PackageManager.PERMISSION_GRANTED) {
                        runOnUiThread(new Runnable() {
                            @Override public void run() {
                                requestPermissions(new String[]{
                                        Manifest.permission.WRITE_EXTERNAL_STORAGE}, REQ_STORAGE);
                            }
                        });
                        toast("Storage permission do, phir dobara download karo");
                        return;
                    }
                    File dir = Environment.getExternalStoragePublicDirectory(
                            Environment.DIRECTORY_DOWNLOADS);
                    if (!dir.exists()) dir.mkdirs();
                    File f = new File(dir, safeName);
                    FileOutputStream out = new FileOutputStream(f);
                    out.write(bytes);
                    out.close();
                }
                toast("File Downloads me save ho gayi: " + safeName);
            } catch (Exception e) {
                toast("File save nahi hui: " + e.getMessage());
            }
        }

        private String sanitizeFilename(String name) {
            if (name == null || name.trim().isEmpty()) return "shop-billing-file";
            String safe = name.replaceAll("[^A-Za-z0-9._-]", "_");
            if (safe.startsWith(".")) safe = "_" + safe;
            if (safe.length() > 120) safe = safe.substring(0, 120);
            return safe;
        }
    }
}
