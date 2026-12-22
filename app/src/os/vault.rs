//! The saved sign-in is a file only this user may read, the way ssh keeps its keys. Linux has no one
//! place for secrets that is always there, and a Mac would ask again after every update.

pub fn seal(data: &[u8]) -> Option<Vec<u8>> { Some(data.to_vec()) }
pub fn open(data: &[u8]) -> Option<Vec<u8>> { Some(data.to_vec()) }
