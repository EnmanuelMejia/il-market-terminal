package dev.interstitiumlabs.terminal;

import android.graphics.Color;
import android.os.Bundle;
import android.view.ViewGroup;
import android.webkit.WebView;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // Keep the WebView clear of the system bars (same shell behaviour as
        // the fleet's IL app: reserve the bars' own heights as margins and
        // pin the bar colours to the terminal's near-black chrome).
        getWindow().setStatusBarColor(Color.parseColor("#000000"));
        getWindow().setNavigationBarColor(Color.parseColor("#000000"));
        applySystemBarMargins();
    }

    private int systemDimenPx(String name) {
        int id = getResources().getIdentifier(name, "dimen", "android");
        return (id > 0) ? getResources().getDimensionPixelSize(id) : 0;
    }

    private void applySystemBarMargins() {
        if (getBridge() == null || getBridge().getWebView() == null) {
            return;
        }
        WebView webView = getBridge().getWebView();
        if (webView.getLayoutParams() instanceof ViewGroup.MarginLayoutParams) {
            ViewGroup.MarginLayoutParams lp =
                    (ViewGroup.MarginLayoutParams) webView.getLayoutParams();
            lp.topMargin = systemDimenPx("status_bar_height");
            lp.bottomMargin = systemDimenPx("navigation_bar_height");
            webView.setLayoutParams(lp);
        }
    }
}
