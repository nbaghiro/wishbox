package dev.wishbox.webview;

import android.app.Activity;
import android.os.Bundle;
import android.webkit.WebView;

// Opens the page the runner names as the intent's data in a WebView with JavaScript on.
public final class MainActivity extends Activity {
    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        WebView view = new WebView(this);
        view.getSettings().setJavaScriptEnabled(true);
        setContentView(view);
        String url = getIntent().getDataString();
        view.loadUrl(url == null ? "about:blank" : url);
    }
}
