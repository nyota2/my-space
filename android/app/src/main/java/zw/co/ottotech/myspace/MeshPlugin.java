package zw.co.ottotech.myspace;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.location.LocationManager;
import android.net.Uri;
import android.provider.Settings;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;

import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.location.LocationManagerCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.nearby.Nearby;
import com.google.android.gms.nearby.connection.AdvertisingOptions;
import com.google.android.gms.nearby.connection.ConnectionInfo;
import com.google.android.gms.nearby.connection.ConnectionLifecycleCallback;
import com.google.android.gms.nearby.connection.ConnectionResolution;
import com.google.android.gms.nearby.connection.ConnectionsClient;
import com.google.android.gms.nearby.connection.DiscoveredEndpointInfo;
import com.google.android.gms.nearby.connection.DiscoveryOptions;
import com.google.android.gms.nearby.connection.EndpointDiscoveryCallback;
import com.google.android.gms.nearby.connection.Payload;
import com.google.android.gms.nearby.connection.PayloadCallback;
import com.google.android.gms.nearby.connection.PayloadTransferUpdate;
import com.google.android.gms.nearby.connection.Strategy;

import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.LinkedList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Nearby mesh: phones running My Space find each other over Bluetooth and Wi-Fi Direct
 * (Google Nearby Connections, P2P_CLUSTER) with no network. Every phone both advertises and
 * discovers. Messages are flooded: each phone shows a message once and passes it on to its other
 * connections until its hop count runs out. Recent messages are also handed to phones that connect
 * later, so an SOS keeps spreading as people move around.
 */
@CapacitorPlugin(
    name = "Mesh",
    permissions = {
        @Permission(alias = "location", strings = { Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION }),
        @Permission(alias = "bluetooth", strings = { Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_ADVERTISE, Manifest.permission.BLUETOOTH_CONNECT }),
        @Permission(alias = "wifi", strings = { Manifest.permission.NEARBY_WIFI_DEVICES }),
        @Permission(alias = "notify", strings = { Manifest.permission.POST_NOTIFICATIONS }),
    }
)
public class MeshPlugin extends Plugin {
    private static final String SERVICE_ID = "zw.co.ottotech.myspace.mesh";
    private static final Strategy STRATEGY = Strategy.P2P_CLUSTER;
    private static final int MAX_BYTES = 8 * 1024;
    private static final long KEEP_MS = 60 * 60 * 1000L; // pass posts and SOS on to newcomers for an hour
    private static final long KEEP_PRIVATE_MS = 3 * 24 * 60 * 60 * 1000L; // private messages: three days, until they reach her
    private static final int KEEP_COUNT = 150;

    private static final String CHANNEL = "nearby_sos";

    private ConnectionsClient client;
    private String myName = "";
    private String alertText = "";
    private boolean running = false;
    private volatile boolean inBackground = false;
    private final Set<String> peers = ConcurrentHashMap.newKeySet();
    private final Set<String> pending = ConcurrentHashMap.newKeySet();
    private final Map<String, String> found = new ConcurrentHashMap<>(); // endpoint id -> its name
    private final Runnable retry = new Runnable() {
        @Override
        public void run() {
            if (!running) return;
            for (String id : found.keySet()) if (!peers.contains(id) && !pending.contains(id)) connect(id);
            main.postDelayed(this, 8000);
        }
    };
    private final Map<String, Boolean> seen = new LinkedHashMap<String, Boolean>(64, 0.75f, false) {
        @Override
        protected boolean removeEldestEntry(Map.Entry<String, Boolean> e) { return size() > 1000; }
    };
    private final LinkedList<Stored> recent = new LinkedList<>();
    private final Handler main = new Handler(Looper.getMainLooper());

    private static class Stored {
        final String json;
        final long at;
        final long keepMs;
        Stored(String json, long at, long keepMs) { this.json = json; this.at = at; this.keepMs = keepMs; }
    }

    @Override
    public void load() {
        client = Nearby.getConnectionsClient(getContext());
    }

    // ---------- permissions ----------
    private static final String TAG = "MySpaceMesh";

    // Google Nearby needs precise location to scan for phones, on every Android version.
    private boolean needsLocation() {
        return true;
    }

    private String[] neededAliases() {
        List<String> a = new ArrayList<>();
        if (needsLocation()) a.add("location");
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) a.add("bluetooth");
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) a.add("wifi");
        return a.toArray(new String[0]);
    }

    // Notifications are asked for at the same time, but Nearby still works without them.
    private String[] askedAliases() {
        List<String> a = new ArrayList<>(java.util.Arrays.asList(neededAliases()));
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) a.add("notify");
        return a.toArray(new String[0]);
    }

    private boolean allGranted() {
        for (String alias : neededAliases()) {
            if (getPermissionState(alias) != PermissionState.GRANTED) return false;
        }
        return true;
    }

    private boolean bluetoothOn() {
        try {
            BluetoothManager m = (BluetoothManager) getContext().getSystemService(Context.BLUETOOTH_SERVICE);
            BluetoothAdapter a = m == null ? null : m.getAdapter();
            return a != null && a.isEnabled();
        } catch (Exception e) {
            return true; // cannot tell: let Nearby try
        }
    }

    private boolean locationOn() {
        if (!needsLocation()) return true;
        LocationManager lm = (LocationManager) getContext().getSystemService(Context.LOCATION_SERVICE);
        return lm == null || LocationManagerCompat.isLocationEnabled(lm);
    }

    // Shows Android's own "Turn on Bluetooth?" question.
    private void askBluetooth() {
        try {
            getActivity().startActivity(new Intent(BluetoothAdapter.ACTION_REQUEST_ENABLE));
        } catch (Exception ignored) { }
    }

    // ---------- methods called from the app ----------
    @PluginMethod
    public void start(PluginCall call) {
        String name = call.getString("name", "");
        myName = name == null || name.isEmpty() ? Long.toHexString(System.nanoTime()) : name;
        String alert = call.getString("alert", "");
        alertText = alert == null ? "" : alert;
        if (!allGranted()) {
            requestPermissionForAliases(askedAliases(), call, "permissionsDone");
            return;
        }
        begin(call);
    }

    @PermissionCallback
    private void permissionsDone(PluginCall call) {
        if (allGranted()) { begin(call); return; }
        Context ctx = getContext();
        boolean fine = ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
        boolean coarse = ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
        if (needsLocation() && coarse && !fine) { call.reject("permission_approximate"); return; }
        for (String alias : neededAliases()) {
            if (getPermissionState(alias) == PermissionState.DENIED) { call.reject("permission_blocked"); return; }
        }
        call.reject("permission_denied");
    }

    // The app asks for a plain notification, e.g. a private message for her arrived while My Space is closed.
    @PluginMethod
    public void notifyUser(PluginCall call) {
        String text = call.getString("text", "");
        if (inBackground && text != null && !text.isEmpty()) alert(text, 117);
        call.resolve();
    }

    // Opens this app's page in the phone's Settings (Permissions is one tap from there).
    @PluginMethod
    public void openSettings(PluginCall call) {
        try {
            Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", getContext().getPackageName(), null));
            getActivity().startActivity(i);
            call.resolve();
        } catch (Exception e) {
            call.reject("cannot_open");
        }
    }

    // Sends the app itself to another phone (Bluetooth, Quick Share, SHAREit...), no internet needed.
    @PluginMethod
    public void shareApp(PluginCall call) {
        try {
            Context ctx = getContext();
            File dir = new File(ctx.getCacheDir(), "share");
            if (!dir.exists() && !dir.mkdirs()) throw new Exception("no_dir");
            File out = new File(dir, "Calculator.apk");
            try (InputStream in = new FileInputStream(new File(ctx.getApplicationInfo().sourceDir)); OutputStream os = new FileOutputStream(out)) {
                byte[] buf = new byte[64 * 1024];
                int n;
                while ((n = in.read(buf)) > 0) os.write(buf, 0, n);
            }
            Uri uri = FileProvider.getUriForFile(ctx, ctx.getPackageName() + ".fileprovider", out);
            Intent send = new Intent(Intent.ACTION_SEND);
            send.setType("application/vnd.android.package-archive");
            send.putExtra(Intent.EXTRA_STREAM, uri);
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getActivity().startActivity(Intent.createChooser(send, "Calculator"));
            call.resolve();
        } catch (Exception e) {
            Log.w(TAG, "share failed: " + e);
            call.reject("share_failed");
        }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        halt();
        call.resolve();
    }

    @PluginMethod
    public void send(PluginCall call) {
        String data = call.getString("data", "");
        if (data == null || data.isEmpty() || data.getBytes(StandardCharsets.UTF_8).length > MAX_BYTES) {
            call.reject("bad_message");
            return;
        }
        try {
            JSONObject o = new JSONObject(data);
            String id = o.getString("id");
            synchronized (seen) { seen.put(id, true); }
            if (!"hear".equals(o.optString("type")) && !"hi".equals(o.optString("type"))) keep(data);
            broadcast(data, null);
            JSObject r = new JSObject();
            r.put("peers", peers.size());
            call.resolve(r);
        } catch (Exception e) {
            call.reject("bad_message");
        }
    }

    @PluginMethod
    public void status(PluginCall call) {
        JSObject r = new JSObject();
        r.put("running", running);
        r.put("peers", peers.size());
        call.resolve(r);
    }

    // ---------- Nearby Connections ----------
    private void begin(PluginCall call) {
        if (running) { call.resolve(); return; }
        if (!locationOn()) { call.reject("location_off"); return; }
        // Android 13 and newer will not let Nearby switch Bluetooth on by itself.
        if (!bluetoothOn() && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            askBluetooth();
            call.reject("bluetooth_off");
            return;
        }
        running = true;
        AdvertisingOptions adv = new AdvertisingOptions.Builder().setStrategy(STRATEGY).build();
        DiscoveryOptions disc = new DiscoveryOptions.Builder().setStrategy(STRATEGY).build();
        client.startAdvertising(myName, SERVICE_ID, lifecycle, adv)
            .addOnSuccessListener(v -> client.startDiscovery(SERVICE_ID, discovery, disc)
                .addOnSuccessListener(x -> {
                    Log.i(TAG, "started as " + myName);
                    main.removeCallbacks(retry);
                    main.postDelayed(retry, 8000);
                    call.resolve();
                })
                .addOnFailureListener(e -> { Log.w(TAG, "discovery failed: " + reason(e)); halt(); call.reject(explain(e)); }))
            .addOnFailureListener(e -> { Log.w(TAG, "advertising failed: " + reason(e)); halt(); call.reject(explain(e)); });
    }

    // Turn a failure into something the app can explain in plain words.
    private String explain(Exception e) {
        if (!bluetoothOn()) { askBluetooth(); return "bluetooth_off"; }
        if (!locationOn()) return "location_off";
        return reason(e);
    }

    private void halt() {
        running = false;
        main.removeCallbacks(retry);
        found.clear();
        try {
            client.stopAdvertising();
            client.stopDiscovery();
            client.stopAllEndpoints();
        } catch (Exception ignored) { }
        peers.clear();
        pending.clear();
        synchronized (recent) { recent.clear(); }
        synchronized (seen) { seen.clear(); }
        emitPeers();
    }

    private static String reason(Exception e) {
        if (e instanceof ApiException) return "nearby_error_" + ((ApiException) e).getStatusCode();
        return e.getMessage() == null ? "nearby_error" : e.getMessage();
    }

    private final EndpointDiscoveryCallback discovery = new EndpointDiscoveryCallback() {
        @Override
        public void onEndpointFound(@NonNull String id, @NonNull DiscoveredEndpointInfo info) {
            if (!SERVICE_ID.equals(info.getServiceId())) return;
            String other = info.getEndpointName();
            Log.i(TAG, "found " + other + " (" + id + ")");
            found.put(id, other);
            if (peers.contains(id) || pending.contains(id)) return;
            // Both phones see each other; the one with the smaller name asks first, so requests do not collide.
            // The other one tries too after a few seconds, in case the first request fails.
            long delay = myName.compareTo(other) < 0 ? 0 : 4000;
            main.postDelayed(() -> connect(id), delay);
        }

        @Override
        public void onEndpointLost(@NonNull String id) {
            Log.i(TAG, "lost " + id);
            found.remove(id);
        }
    };

    private void connect(String id) {
        if (!running || peers.contains(id) || pending.contains(id)) return;
        pending.add(id);
        client.requestConnection(myName, id, lifecycle).addOnFailureListener(e -> {
            Log.w(TAG, "connect to " + id + " failed: " + reason(e) + " (will retry)");
            pending.remove(id);
        });
    }

    private final ConnectionLifecycleCallback lifecycle = new ConnectionLifecycleCallback() {
        @Override
        public void onConnectionInitiated(@NonNull String id, @NonNull ConnectionInfo info) {
            pending.add(id);
            client.acceptConnection(id, payloads);
        }

        @Override
        public void onConnectionResult(@NonNull String id, @NonNull ConnectionResolution result) {
            pending.remove(id);
            Log.i(TAG, "connection " + id + ": " + result.getStatus().getStatusCode());
            if (result.getStatus().isSuccess()) {
                peers.add(id);
                emitPeers();
                handOver(id);
            }
        }

        @Override
        public void onDisconnected(@NonNull String id) {
            Log.i(TAG, "disconnected " + id);
            peers.remove(id);
            pending.remove(id);
            emitPeers();
        }
    };

    private final PayloadCallback payloads = new PayloadCallback() {
        @Override
        public void onPayloadReceived(@NonNull String from, @NonNull Payload payload) {
            if (payload.getType() != Payload.Type.BYTES || payload.asBytes() == null) return;
            byte[] bytes = payload.asBytes();
            if (bytes.length > MAX_BYTES) return;
            received(from, new String(bytes, StandardCharsets.UTF_8));
        }

        @Override
        public void onPayloadTransferUpdate(@NonNull String from, @NonNull PayloadTransferUpdate update) { }
    };

    private void received(String from, String data) {
        try {
            JSONObject o = new JSONObject(data);
            String id = o.getString("id");
            synchronized (seen) {
                if (seen.containsKey(id)) return;
                seen.put(id, true);
            }
            JSObject ev = new JSObject();
            ev.put("data", data);
            notifyListeners("message", ev, true);
            if (inBackground && "sos".equals(o.optString("type"))) alert(alertText.isEmpty() ? "Important update available" : alertText, 116);
            int ttl = o.optInt("ttl", 0);
            if (ttl > 0) {
                o.put("ttl", ttl - 1);
                String next = o.toString();
                if (!"hear".equals(o.optString("type")) && !"hi".equals(o.optString("type"))) keep(next);
                broadcast(next, from);
            }
        } catch (Exception ignored) {
            // Not a My Space message: ignore it.
        }
    }

    private void broadcast(String data, String except) {
        List<String> to = new ArrayList<>(peers);
        if (except != null) to.remove(except);
        if (to.isEmpty()) return;
        client.sendPayload(to, Payload.fromBytes(data.getBytes(StandardCharsets.UTF_8)));
    }

    private void keep(String data) {
        synchronized (recent) {
            String type = "";
            try { type = new JSONObject(data).optString("type"); } catch (Exception ignored) { }
            long keepMs = "dm".equals(type) || "ack".equals(type) ? KEEP_PRIVATE_MS : KEEP_MS;
            recent.add(new Stored(data, System.currentTimeMillis(), keepMs));
            while (recent.size() > KEEP_COUNT) recent.removeFirst();
        }
    }

    // A phone that just connected gets the recent messages it may have missed.
    private void handOver(String id) {
        long now = System.currentTimeMillis();
        List<String> out = new ArrayList<>();
        synchronized (recent) {
            Iterator<Stored> it = recent.iterator();
            while (it.hasNext()) {
                Stored s = it.next();
                if (now - s.at > s.keepMs) it.remove();
                else out.add(s.json);
            }
        }
        for (String json : out) client.sendPayload(id, Payload.fromBytes(json.getBytes(StandardCharsets.UTF_8)));
    }

    private void emitPeers() {
        JSObject ev = new JSObject();
        ev.put("count", peers.size());
        notifyListeners("peers", ev);
    }

    // While the app is in the background, an SOS or a private message shows a notification that looks like
    // an ordinary Calculator update, so nobody looking at her phone can tell what it is.
    // It says nothing about My Space; tapping it opens the calculator.
    private void alert(String text, int id) {
        try {
            Context ctx = getContext();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                NotificationManager nm = ctx.getSystemService(NotificationManager.class);
                if (nm != null && nm.getNotificationChannel(CHANNEL) == null) {
                    NotificationChannel ch = new NotificationChannel(CHANNEL, "Updates", NotificationManager.IMPORTANCE_HIGH);
                    ch.enableVibration(true);
                    ch.setVibrationPattern(new long[] { 0, 500, 200, 500, 200, 500 });
                    nm.createNotificationChannel(ch);
                }
            }
            Intent open = ctx.getPackageManager().getLaunchIntentForPackage(ctx.getPackageName());
            PendingIntent tap = open == null ? null
                : PendingIntent.getActivity(ctx, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
            NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, CHANNEL)
                .setSmallIcon(android.R.drawable.stat_sys_download_done)
                .setContentTitle("Calculator")
                .setContentText(text)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_MESSAGE)
                .setVibrate(new long[] { 0, 500, 200, 500, 200, 500 })
                .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
                .setAutoCancel(true);
            if (tap != null) b.setContentIntent(tap);
            NotificationManagerCompat.from(ctx).notify(id, b.build());
        } catch (SecurityException ignored) {
            // Notifications not allowed: the alert shows when she next opens My Space.
        } catch (Exception ignored) { }
    }

    @Override
    protected void handleOnPause() {
        inBackground = true;
    }

    @Override
    protected void handleOnResume() {
        inBackground = false;
    }

    @Override
    protected void handleOnDestroy() {
        halt();
    }
}
