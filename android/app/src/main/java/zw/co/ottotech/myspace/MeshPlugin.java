package zw.co.ottotech.myspace;

import android.Manifest;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;

import androidx.annotation.NonNull;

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
    }
)
public class MeshPlugin extends Plugin {
    private static final String SERVICE_ID = "zw.co.ottotech.myspace.mesh";
    private static final Strategy STRATEGY = Strategy.P2P_CLUSTER;
    private static final int MAX_BYTES = 8 * 1024;
    private static final long KEEP_MS = 60 * 60 * 1000L; // pass recent messages on for an hour
    private static final int KEEP_COUNT = 30;

    private ConnectionsClient client;
    private String myName = "";
    private boolean running = false;
    private final Set<String> peers = ConcurrentHashMap.newKeySet();
    private final Set<String> pending = ConcurrentHashMap.newKeySet();
    private final Map<String, Boolean> seen = new LinkedHashMap<String, Boolean>(64, 0.75f, false) {
        @Override
        protected boolean removeEldestEntry(Map.Entry<String, Boolean> e) { return size() > 1000; }
    };
    private final LinkedList<Stored> recent = new LinkedList<>();
    private final Handler main = new Handler(Looper.getMainLooper());

    private static class Stored {
        final String json;
        final long at;
        Stored(String json, long at) { this.json = json; this.at = at; }
    }

    @Override
    public void load() {
        client = Nearby.getConnectionsClient(getContext());
    }

    // ---------- permissions ----------
    private String[] neededAliases() {
        List<String> a = new ArrayList<>();
        a.add("location");
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) a.add("bluetooth");
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) a.add("wifi");
        return a.toArray(new String[0]);
    }

    private boolean allGranted() {
        for (String alias : neededAliases()) {
            if (getPermissionState(alias) != PermissionState.GRANTED) return false;
        }
        return true;
    }

    // ---------- methods called from the app ----------
    @PluginMethod
    public void start(PluginCall call) {
        String name = call.getString("name", "");
        myName = name == null || name.isEmpty() ? Long.toHexString(System.nanoTime()) : name;
        if (!allGranted()) {
            requestPermissionForAliases(neededAliases(), call, "permissionsDone");
            return;
        }
        begin(call);
    }

    @PermissionCallback
    private void permissionsDone(PluginCall call) {
        if (allGranted()) begin(call);
        else call.reject("permission_denied");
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
            keep(data);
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
        running = true;
        AdvertisingOptions adv = new AdvertisingOptions.Builder().setStrategy(STRATEGY).build();
        DiscoveryOptions disc = new DiscoveryOptions.Builder().setStrategy(STRATEGY).build();
        client.startAdvertising(myName, SERVICE_ID, lifecycle, adv)
            .addOnSuccessListener(v -> client.startDiscovery(SERVICE_ID, discovery, disc)
                .addOnSuccessListener(x -> call.resolve())
                .addOnFailureListener(e -> { halt(); call.reject(reason(e)); }))
            .addOnFailureListener(e -> { halt(); call.reject(reason(e)); });
    }

    private void halt() {
        running = false;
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
            if (!SERVICE_ID.equals(info.getServiceId()) || peers.contains(id) || pending.contains(id)) return;
            // Both phones see each other; only the one with the smaller name asks, so requests do not collide.
            String other = info.getEndpointName();
            long delay = myName.compareTo(other) < 0 ? 0 : 6000;
            main.postDelayed(() -> connect(id), delay);
        }

        @Override
        public void onEndpointLost(@NonNull String id) { }
    };

    private void connect(String id) {
        if (!running || peers.contains(id) || pending.contains(id)) return;
        pending.add(id);
        client.requestConnection(myName, id, lifecycle).addOnFailureListener(e -> pending.remove(id));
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
            if (result.getStatus().isSuccess()) {
                peers.add(id);
                emitPeers();
                handOver(id);
            }
        }

        @Override
        public void onDisconnected(@NonNull String id) {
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
            int ttl = o.optInt("ttl", 0);
            if (ttl > 0) {
                o.put("ttl", ttl - 1);
                String next = o.toString();
                keep(next);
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
            recent.add(new Stored(data, System.currentTimeMillis()));
            while (recent.size() > KEEP_COUNT) recent.removeFirst();
        }
    }

    // A phone that just connected gets the recent messages it may have missed.
    private void handOver(String id) {
        long cutoff = System.currentTimeMillis() - KEEP_MS;
        List<String> out = new ArrayList<>();
        synchronized (recent) {
            Iterator<Stored> it = recent.iterator();
            while (it.hasNext()) {
                Stored s = it.next();
                if (s.at < cutoff) it.remove();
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

    @Override
    protected void handleOnDestroy() {
        halt();
    }
}
