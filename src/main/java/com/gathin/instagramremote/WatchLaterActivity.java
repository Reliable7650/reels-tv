package com.gathin.instagramremote;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.StateListDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.util.LruCache;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.widget.AbsListView;
import android.widget.BaseAdapter;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.GridView;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

import java.util.List;

public final class WatchLaterActivity extends Activity {
    private static final int BACKGROUND = 0xFF0D1118;
    private static final int SURFACE = 0xFF1C2532;
    private static final int MUTED = 0xFFBBC7D6;
    private static final int FOCUS = 0xFFB1DFFF;
    private static final int FULLSCREEN = View.SYSTEM_UI_FLAG_FULLSCREEN
            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY;

    private final LruCache<String, Bitmap> covers = new LruCache<String, Bitmap>(4 * 1024 * 1024) {
        @Override protected int sizeOf(String reel, Bitmap cover) {
            return cover.getAllocationByteCount();
        }
    };
    private WatchLaterStore store;
    private List<String> reels;
    private String currentReel, pressedReel;
    private int pressedKey;
    private boolean held;
    private GridView grid;
    private Button addButton;
    private BaseAdapter adapter;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN
                | WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        getWindow().getDecorView().setSystemUiVisibility(FULLSCREEN);
        store = new WatchLaterStore(this);
        reels = store.reels();
        String candidate = getIntent().getStringExtra("current_reel");
        currentReel = WatchLaterStore.isReel(candidate) ? candidate : null;

        LinearLayout page = new LinearLayout(this);
        page.setOrientation(LinearLayout.VERTICAL);
        page.setPadding(dp(42), dp(24), dp(42), dp(20));
        page.setBackgroundColor(BACKGROUND);
        setContentView(page);

        LinearLayout header = new LinearLayout(this);
        header.setGravity(Gravity.CENTER_VERTICAL);
        header.setPadding(0, 0, 0, dp(18));
        page.addView(header, new LinearLayout.LayoutParams(-1, -2));
        TextView title = label(R.string.watch_later_title, 30, Color.WHITE);
        title.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        androidx.core.view.ViewCompat.setAccessibilityHeading(title, true);
        header.addView(title, new LinearLayout.LayoutParams(0, -2, 1));

        addButton = new Button(this);
        addButton.setId(android.R.id.button1);
        addButton.setTextSize(16);
        addButton.setTextColor(Color.WHITE);
        addButton.setAllCaps(false);
        addButton.setPadding(dp(20), dp(8), dp(20), dp(8));
        addButton.setMinHeight(dp(46));
        addButton.setStateListAnimator(null);
        addButton.setBackground(focusOutline(SURFACE, 12));
        addButton.setNextFocusDownId(android.R.id.list);
        addButton.setOnClickListener(view -> addCurrentReel());
        header.addView(addButton, new LinearLayout.LayoutParams(-2, -2));
        updateAddButton();

        FrameLayout content = new FrameLayout(this);
        page.addView(content, new LinearLayout.LayoutParams(-1, 0, 1));
        grid = new GridView(this);
        grid.setId(android.R.id.list);
        grid.setNumColumns(GridView.AUTO_FIT);
        grid.setColumnWidth(dp(150));
        grid.setStretchMode(GridView.STRETCH_COLUMN_WIDTH);
        grid.setHorizontalSpacing(dp(12));
        grid.setVerticalSpacing(dp(12));
        grid.setDrawSelectorOnTop(true);
        grid.setSelector(focusOutline(Color.TRANSPARENT, 10));
        grid.setFocusable(true);
        grid.setNextFocusUpId(android.R.id.button1);
        grid.setOnFocusChangeListener((view, focused) -> {
            if (!focused) pressedReel = null;
        });
        content.addView(grid, new FrameLayout.LayoutParams(-1, -1));

        LinearLayout empty = new LinearLayout(this);
        empty.setOrientation(LinearLayout.VERTICAL);
        empty.setGravity(Gravity.CENTER);
        ImageView emptyIcon = new ImageView(this);
        emptyIcon.setImageResource(R.drawable.rail_watch_later);
        emptyIcon.setAlpha(.55f);
        empty.addView(emptyIcon, new LinearLayout.LayoutParams(dp(38), dp(38)));
        TextView emptyTitle = label(R.string.watch_later_empty, 22, Color.WHITE);
        emptyTitle.setPadding(0, dp(12), 0, dp(6));
        empty.addView(emptyTitle);
        TextView emptyHint = label(R.string.watch_later_empty_hint, 16, MUTED);
        emptyHint.setGravity(Gravity.CENTER);
        empty.addView(emptyHint);
        content.addView(empty, new FrameLayout.LayoutParams(-1, -1));

        adapter = new BaseAdapter() {
            @Override public int getCount() { return reels.size(); }
            @Override public String getItem(int position) { return reels.get(position); }
            @Override public long getItemId(int position) { return position; }

            @Override public View getView(int position, View recycled, ViewGroup parent) {
                ImageView cover = (ImageView) recycled;
                if (cover == null) {
                    cover = new ImageView(WatchLaterActivity.this);
                    cover.setLayoutParams(new AbsListView.LayoutParams(-1, dp(150)));
                    cover.setBackground(cardBackground(SURFACE, 10, 0));
                    cover.setClipToOutline(true);
                }
                String reel = getItem(position);
                Bitmap bitmap = covers.get(reel);
                if (bitmap == null) {
                    byte[] picture = store.thumbnail(reel);
                    if (picture != null) {
                        bitmap = BitmapFactory.decodeByteArray(picture, 0, picture.length);
                        if (bitmap != null) covers.put(reel, bitmap);
                    }
                }
                cover.setContentDescription(getString(R.string.watch_later_item, position + 1));
                if (bitmap == null) {
                    cover.setScaleType(ImageView.ScaleType.CENTER_INSIDE);
                    cover.setImageResource(R.drawable.rail_watch_later);
                    cover.setImageAlpha(105);
                } else {
                    cover.setScaleType(ImageView.ScaleType.FIT_CENTER);
                    cover.setImageBitmap(bitmap);
                    cover.setImageAlpha(255);
                }
                return cover;
            }
        };
        grid.setAdapter(adapter);
        grid.setEmptyView(empty);
        grid.setOnItemClickListener((parent, view, position, id) -> play(reels.get(position)));
        grid.setOnItemLongClickListener((parent, view, position, id) -> {
            confirmRemoval(reels.get(position));
            return true;
        });

        TextView keys = label(R.string.watch_later_keys, 15, MUTED);
        keys.setPadding(0, dp(13), 0, 0);
        page.addView(keys, new LinearLayout.LayoutParams(-1, -2));
        if (state == null) {
            if (addButton.isEnabled()) addButton.requestFocus();
            else if (!reels.isEmpty()) grid.requestFocus();
        }
    }

    private void updateAddButton() {
        boolean added = reels.contains(currentReel);
        addButton.setText(added ? R.string.watch_later_added : R.string.watch_later_add);
        addButton.setEnabled(currentReel != null && !added);
        addButton.setAlpha(addButton.isEnabled() ? 1f : added ? .84f : .5f);
    }

    private void addCurrentReel() {
        if (!addButton.isEnabled()) return;
        byte[] picture = getIntent().getByteArrayExtra("current_thumbnail");
        if (picture != null && picture.length > WatchLaterStore.MAX_THUMBNAIL_BYTES) picture = null;
        if (!store.add(currentReel, picture)) {
            reload();
            return;
        }
        reload();
        grid.requestFocus();
        grid.setSelection(0);
    }

    private void reload() {
        reels = store.reels();
        adapter.notifyDataSetChanged();
        updateAddButton();
    }

    private void play(String reel) {
        if (!WatchLaterStore.isReel(reel)) return;
        startActivity(new Intent(this, ReelsTvActivity.class).setData(Uri.parse(reel))
                .putExtra("watch_later_replay", true));
    }

    @Override public boolean dispatchKeyEvent(KeyEvent event) {
        int key = event.getKeyCode();
        if (key != KeyEvent.KEYCODE_DPAD_CENTER && key != KeyEvent.KEYCODE_ENTER) {
            return super.dispatchKeyEvent(event);
        }
        if (event.getAction() == KeyEvent.ACTION_UP && key == pressedKey) {
            String reel = pressedReel;
            boolean longPress = held
                    || event.getEventTime() - event.getDownTime() >= ViewConfiguration.getLongPressTimeout();
            pressedKey = 0;
            pressedReel = null;
            if (!event.isCanceled() && grid.hasFocus() && reel != null && reel.equals(grid.getSelectedItem())) {
                if (longPress) confirmRemoval(reel);
                else play(reel);
            }
            return true;
        }
        if (!grid.hasFocus() || event.getAction() != KeyEvent.ACTION_DOWN) {
            return super.dispatchKeyEvent(event);
        }
        if (event.getRepeatCount() == 0) {
            pressedKey = key;
            pressedReel = (String) grid.getSelectedItem();
            held = false;
        } else if (key == pressedKey && (event.getFlags() & KeyEvent.FLAG_LONG_PRESS) != 0) {
            held = true;
        }
        // Let the key come up before opening the dialog, so it cannot confirm removal.
        return true;
    }

    private void confirmRemoval(String reel) {
        AlertDialog dialog = new AlertDialog.Builder(this)
                .setTitle(R.string.watch_later_remove_title)
                .setMessage(R.string.watch_later_remove_hint)
                .setNegativeButton(R.string.watch_later_cancel, null)
                .setPositiveButton(R.string.watch_later_remove, (window, button) -> remove(reel))
                .create();
        dialog.show();
        dialog.getButton(AlertDialog.BUTTON_NEGATIVE).requestFocus();
    }

    private void remove(String reel) {
        int position = reels.indexOf(reel);
        View card = grid.getChildAt(position - grid.getFirstVisiblePosition());
        if (!store.remove(reel)) return;
        covers.remove(reel);
        reload();
        if (reels.isEmpty()) {
            if (addButton.isEnabled()) addButton.requestFocus();
        } else {
            grid.requestFocus();
            int selection = Math.min(position, reels.size() - 1);
            if (card == null) grid.setSelection(selection);
            else grid.setSelectionFromTop(selection, card.getTop() - grid.getListPaddingTop());
        }
    }

    @Override public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) getWindow().getDecorView().setSystemUiVisibility(FULLSCREEN);
        else pressedReel = null;
    }

    @Override protected void onDestroy() {
        store.close();
        super.onDestroy();
    }

    private TextView label(int text, int size, int color) {
        TextView view = new TextView(this);
        view.setText(text);
        view.setTextSize(size);
        view.setTextColor(color);
        return view;
    }

    private StateListDrawable focusOutline(int fill, int radius) {
        StateListDrawable states = new StateListDrawable();
        states.addState(new int[]{android.R.attr.state_pressed}, cardBackground(fill, radius, FOCUS));
        states.addState(new int[]{android.R.attr.state_focused}, cardBackground(fill, radius, FOCUS));
        states.addState(new int[0], fill == Color.TRANSPARENT
                ? new ColorDrawable(Color.TRANSPARENT) : cardBackground(fill, radius, 0));
        return states;
    }

    private GradientDrawable cardBackground(int fill, int radius, int outline) {
        GradientDrawable shape = new GradientDrawable();
        shape.setColor(fill);
        shape.setCornerRadius(dp(radius));
        if (outline != 0) shape.setStroke(dp(3), outline);
        return shape;
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }
}
