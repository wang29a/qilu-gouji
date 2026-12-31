use std::{fs, io, path::Path};

pub fn read_hand(path: &Path) -> Option<String> {
    let file = path.with_extension("hand");
    if fs::metadata(&file).ok()?.len() > 8192 {
        return None;
    }
    fs::read_to_string(file).ok()
}

pub fn write_hand(path: &Path, draft: &str) -> io::Result<()> {
    let stage = path.with_extension("hand.new");
    fs::write(&stage, draft)?;
    fs::rename(stage, path.with_extension("hand"))
}

pub fn read(path: &Path) -> String {
    match fs::read_to_string(path) {
        Ok(s) if !s.trim().is_empty() => s,
        Err(e) if e.kind() == io::ErrorKind::NotFound && !path.with_extension("bak").is_file() => {
            String::new()
        }
        _ => "invalid".into(),
    }
}

// Only rotate an accepted save. Replacing an unreadable primary with its
// backup must never copy the bad bytes over the last good checkpoint.
pub fn write(path: &Path, data: &str, trusted: bool) -> io::Result<()> {
    fs::create_dir_all(path.parent().unwrap())?;
    let stage = path.with_extension("new");
    fs::write(&stage, data)?;
    if trusted && path.is_file() {
        let copy = path.with_extension("prev");
        // All files are siblings. A hard link keeps the old inode alive
        // after the atomic replacement, without writing the save twice.
        match fs::remove_file(&copy) {
            Err(e) if e.kind() != io::ErrorKind::NotFound => return Err(e),
            _ => {}
        }
        if fs::hard_link(path, &copy).is_err() {
            fs::copy(path, &copy)?;
        }
        fs::rename(copy, path.with_extension("bak"))?;
    }
    fs::rename(stage, path)?;
    // The committed revision invalidates the old selection even if cleanup
    // is interrupted. Never remove it while the full save is still pending.
    let _ = fs::remove_file(path.with_extension("hand"));
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn hand_survives_failed_checkpoint_without_replacing_backup() {
        let dir = std::env::temp_dir().join(format!("qilu-hand-{}", std::process::id()));
        let path = dir.join("solo.json");
        let backup = path.with_extension("bak");
        write(&path, "old", false).unwrap();
        write(&path, "current", true).unwrap();
        write_hand(&path, "first").unwrap();
        write_hand(&path, "second").unwrap();
        fs::create_dir(path.with_extension("new")).unwrap();
        assert!(write(&path, "next", true).is_err());
        assert_eq!(read_hand(&path).as_deref(), Some("second"));
        assert_eq!(read(&path), "current");
        assert_eq!(read(&backup), "old");
        fs::remove_dir(path.with_extension("new")).unwrap();
        write(&path, "next", true).unwrap();
        assert_eq!(read(&backup), "current");
        assert_eq!(read_hand(&path), None);
        fs::write(path.with_extension("hand"), [0; 8193]).unwrap();
        assert_eq!(read_hand(&path), None);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn rotates_only_accepted_checkpoints() {
        let dir = std::env::temp_dir().join(format!("qilu-restore-{}", std::process::id()));
        let path = dir.join("solo.json");
        let backup = dir.join("solo.bak");
        assert_eq!(read(&path), "");
        write(&path, "one", false).unwrap();
        write(&path, "two", true).unwrap();
        assert_eq!(read(&backup), "one");
        write(&path, "three", true).unwrap();
        assert_eq!(read(&backup), "two");
        fs::write(&path, "").unwrap();
        assert_eq!(read(&path), "invalid");
        write(&path, &read(&backup), false).unwrap();
        assert_eq!(read(&path), "two");
        assert_eq!(read(&backup), "two");
        fs::remove_file(&path).unwrap();
        assert_eq!(read(&path), "invalid");
        fs::remove_dir_all(dir).unwrap();
    }
}
