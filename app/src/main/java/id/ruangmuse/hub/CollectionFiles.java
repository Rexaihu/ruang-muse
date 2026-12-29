package id.ruangmuse.hub;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import java.io.*;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;

/** User-selected portable prompt/skill files. No persistent URI grants. */
final class CollectionFiles {
    private static final int REQUEST = 6134, LIMIT = 8 * 1024 * 1024;
    private final MainActivity owner;
    private String kind, body;
    CollectionFiles(MainActivity owner) { this.owner = owner; }

    void choose(JSONObject cmd) {
        String type = cmd.optString("kind");
        if (kind != null || !(type.equals("stock") || type.equals("skills"))) return;
        boolean write = cmd.has("body");
        kind = type;
        body = write ? cmd.optString("body") : null;
        Intent intent = new Intent(write ? Intent.ACTION_CREATE_DOCUMENT : Intent.ACTION_OPEN_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE).setType(write ? "application/json" : "*/*");
        if (write) intent.putExtra(Intent.EXTRA_TITLE, "Ruang-Muse-" + kind + ".json");
        try { owner.startActivityForResult(intent, REQUEST); }
        catch (RuntimeException e) {
            kind = body = null;
            owner.toast("File picker is not available.");
        }
    }

    boolean result(int code, int status, Intent data) {
        if (code != REQUEST) return false;
        String type = kind, content = body;
        kind = body = null;
        if (type == null || status != Activity.RESULT_OK) return true;
        Uri uri = data == null ? null : data.getData();
        if (uri == null || !"content".equals(uri.getScheme())) {
            owner.toast("Unsupported file location.");
            return true;
        }
        new Thread(() -> {
            try {
                if (content != null) {
                    byte[] bytes = content.getBytes(StandardCharsets.UTF_8);
                    if (bytes.length > LIMIT) throw new IOException();
                    try (OutputStream out = owner.getContentResolver().openOutputStream(uri,"wt")) {
                        if (out == null) throw new IOException();
                        out.write(bytes);
                    }
                    owner.runOnUiThread(() -> owner.toast("Collection exported."));
                } else {
                    try (InputStream in = owner.getContentResolver().openInputStream(uri)) {
                        if (in == null) throw new IOException();
                        ByteArrayOutputStream buf = new ByteArrayOutputStream();
                        byte[] chunk = new byte[8192];
                        for (int n; (n = in.read(chunk)) > 0;) {
                            if (buf.size() + n > LIMIT) throw new IOException();
                            buf.write(chunk,0,n);
                        }
                        String raw = StandardCharsets.UTF_8.newDecoder()
                                .decode(ByteBuffer.wrap(buf.toByteArray())).toString();
                        owner.runOnUiThread(() -> owner.event(Muse.json("kind","collection",
                                "collection",type,"body",raw)));
                    }
                }
            } catch (IOException | RuntimeException error) {
                owner.runOnUiThread(() -> owner.toast("Failed to process the collection. Limit is 8 MiB."));
            }
        }, "collection-files").start();
        return true;
    }
}
