mod db;
mod fonts;
mod fs_ops;
mod media;
mod models;

use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            let handle = app.handle();
            let db_state = db::init_db(handle)?;
            app.manage(db_state);

            // Allow media directory in asset protocol scope on startup
            if let Ok(data_dir) = db::app_data_dir(handle) {
                let media_dir = data_dir.join("media");
                let _ = std::fs::create_dir_all(&media_dir);
                let _ = app
                    .asset_protocol_scope()
                    .allow_directory(&media_dir, true);
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            db::get_workspace_state,
            db::create_group,
            db::rename_group,
            db::delete_group,
            db::reorder_groups,
            db::upsert_note,
            db::delete_note,
            db::set_note_group,
            db::set_note_pinned,
            db::save_session_state,
            fonts::list_system_fonts,
            media::save_clipboard_image,
            media::read_clipboard_text,
            media::write_clipboard_text,
            media::save_base64_image,
            media::check_files_exist,
            media::reveal_in_explorer,
            media::open_external_url,
            media::run_media_cleanup,
            media::read_image_as_data_url,
            media::read_media_file_bytes,
            media::save_shared_media_bytes,
            fs_ops::read_external_file,
            fs_ops::write_external_file,
            fs_ops::allow_asset_path,
            fs_ops::delete_external_file,
            fs_ops::get_startup_files,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Notepad Pro");
}
