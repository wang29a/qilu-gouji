use std::{fs, io, path::Path};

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
    fs::rename(stage, path)
}

#[cfg(test)]
mod tests {
    use super::*;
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
