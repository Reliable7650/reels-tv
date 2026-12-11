package com.gathin.instagramremote;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;

import java.util.ArrayList;
import java.util.List;
import java.util.regex.Pattern;

final class WatchLaterStore extends SQLiteOpenHelper {
    static final int MAX_THUMBNAIL_BYTES = 256 * 1024;
    private static final int MAX_REEL_LENGTH = 256;
    private static final Pattern REEL = Pattern.compile("https://www\\.instagram\\.com/reel/[A-Za-z0-9_-]+/");

    WatchLaterStore(Context context) {
        super(context.getApplicationContext(), "watch-later.db", null, 1);
    }

    static boolean isReel(String reel) {
        return reel != null && reel.length() <= MAX_REEL_LENGTH && REEL.matcher(reel).matches();
    }

    @Override public void onCreate(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE watch_later (saved_order INTEGER PRIMARY KEY, reel TEXT NOT NULL UNIQUE, thumbnail BLOB)");
    }

    @Override public void onUpgrade(SQLiteDatabase db, int oldVersion, int newVersion) {
        throw new IllegalStateException("Unsupported watch-later database upgrade from " + oldVersion + " to " + newVersion);
    }

    List<String> reels() {
        List<String> result = new ArrayList<>();
        try (Cursor rows = getReadableDatabase().query("watch_later", new String[]{"reel"},
                null, null, null, null, "saved_order DESC")) {
            while (rows.moveToNext()) result.add(rows.getString(0));
        }
        return result;
    }

    boolean add(String reel, byte[] thumbnail) {
        if (!isReel(reel) || (thumbnail != null && thumbnail.length > MAX_THUMBNAIL_BYTES)) return false;
        ContentValues entry = new ContentValues(2);
        entry.put("reel", reel);
        entry.put("thumbnail", thumbnail);
        return getWritableDatabase().insertWithOnConflict("watch_later", null, entry,
                SQLiteDatabase.CONFLICT_IGNORE) != -1;
    }

    boolean contains(String reel) {
        if (!isReel(reel)) return false;
        try (Cursor row = getReadableDatabase().query("watch_later", new String[]{"saved_order"},
                "reel = ?", new String[]{reel}, null, null, null)) {
            return row.moveToFirst();
        }
    }

    byte[] thumbnail(String reel) {
        if (!isReel(reel)) return null;
        try (Cursor row = getReadableDatabase().query("watch_later", new String[]{"thumbnail"},
                "reel = ?", new String[]{reel}, null, null, null)) {
            return row.moveToFirst() && !row.isNull(0) ? row.getBlob(0) : null;
        }
    }

    boolean remove(String reel) {
        return isReel(reel) && getWritableDatabase().delete("watch_later", "reel = ?", new String[]{reel}) == 1;
    }
}
