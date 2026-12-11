package com.veni.app;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    private static final String HOST = "veniapp.vercel.app";
    private static final String OLD_HOST = "turnito-eta.vercel.app"; // enlaces viejos: se abren en la dirección nueva

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        openLink(getIntent()); // abierta desde un enlace (WhatsApp, etc.): esa página en vez del panel
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        openLink(intent); // la app ya estaba abierta
    }

    /** Solo enlaces https de Vení; cualquier otro se ignora y queda la página actual. */
    private void openLink(Intent intent) {
        if (intent == null || !Intent.ACTION_VIEW.equals(intent.getAction())) return;
        Uri uri = intent.getData();
        if (uri == null || !"https".equals(uri.getScheme())) return;
        if (!HOST.equals(uri.getHost()) && !OLD_HOST.equals(uri.getHost())) return;
        if (getBridge() == null || getBridge().getWebView() == null) return;
        final String url = uri.buildUpon().authority(HOST).build().toString();
        getBridge().getWebView().post(() -> getBridge().getWebView().loadUrl(url));
    }
}
