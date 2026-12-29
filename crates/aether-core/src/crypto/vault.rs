use crate::error::{CoreError, CoreResult};
use crate::storage::atomic::write_bytes_atomic;
use aes_gcm::{
    Aes256Gcm, Nonce,
    aead::{Aead, Generate, Key, KeyInit},
};
use argon2::Argon2;
use base64::{Engine, engine::general_purpose::STANDARD as B64};
use rand::RngExt;
use serde::{Deserialize, Serialize};
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::Path;
use zeroize::{Zeroize, Zeroizing};

const VAULT_KEY_FILE: &str = ".vault.key";
const NONCE_LEN: usize = 12;
const DPAPI_PREFIX: &str = "dpapi:v1:";

/// Authenticated symmetric vault protecting saved SSH passwords, private keys, and passphrases at rest.
/// Uses OS DPAPI protection for the vault seed on Windows, 0o600 atomic creation on Unix,
/// Argon2id key derivation, AES-256-GCM with fresh 96-bit random nonces, and memory zeroization.
pub struct SecretVault {
    key: [u8; 32],
}

impl Drop for SecretVault {
    fn drop(&mut self) {
        self.key.zeroize();
    }
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct EncryptedBackupEnvelope {
    version: u8,
    kdf: String,
    salt: String,
    nonce: String,
    ciphertext: String,
}

fn read_vault_seed_from_disk(key_path: &Path) -> CoreResult<Zeroizing<Vec<u8>>> {
    let encoded = Zeroizing::new(fs::read_to_string(key_path)?);
    let trimmed = encoded.trim();
    if let Some(dpapi_b64) = trimmed.strip_prefix(DPAPI_PREFIX) {
        let protected = B64
            .decode(dpapi_b64)
            .map_err(|e| CoreError::Crypto(format!("corrupt dpapi vault seed: {e}")))?;
        dpapi_unprotect(&protected)
    } else {
        let decoded = Zeroizing::new(
            B64.decode(trimmed)
                .map_err(|e| CoreError::Crypto(format!("corrupt vault seed: {e}")))?,
        );
        // Transparently upgrade legacy plaintext .vault.key to OS-protected DPAPI on Windows.
        #[cfg(windows)]
        if decoded.len() >= 48
            && let Ok(protected) = dpapi_protect(&decoded)
        {
            let upgraded = Zeroizing::new(format!("{DPAPI_PREFIX}{}", B64.encode(protected)));
            let _ = write_bytes_atomic(key_path, upgraded.as_bytes(), true);
        }
        Ok(decoded)
    }
}

impl SecretVault {
    pub fn open_or_init(data_dir: &Path) -> CoreResult<Self> {
        fs::create_dir_all(data_dir)?;
        let key_path = data_dir.join(VAULT_KEY_FILE);

        let seed: Zeroizing<Vec<u8>> = if key_path.exists() {
            read_vault_seed_from_disk(&key_path)?
        } else {
            let mut raw = Zeroizing::new(vec![0u8; 48]);
            rand::rng().fill(&mut raw[..]);
            let stored = encode_vault_seed_for_disk(&raw)?;

            // Use `create_new(true)` so concurrent dual-launch instances never overwrite
            // each other's newly created vault seed.
            let mut opts = OpenOptions::new();
            opts.write(true).create_new(true);
            #[cfg(unix)]
            {
                use std::os::unix::fs::OpenOptionsExt;
                opts.mode(0o600);
            }

            match opts.open(&key_path) {
                Ok(mut file) => {
                    if let Err(err) = file
                        .write_all(stored.as_bytes())
                        .and_then(|()| file.sync_all())
                    {
                        let _ = fs::remove_file(&key_path);
                        return Err(err.into());
                    }
                    raw
                }
                Err(err) if err.kind() == std::io::ErrorKind::AlreadyExists => {
                    read_vault_seed_from_disk(&key_path)?
                }
                Err(err) => return Err(err.into()),
            }
        };

        if seed.len() < 48 {
            return Err(CoreError::Crypto("invalid vault seed length".into()));
        }

        let mut derived = [0u8; 32];
        let (secret_material, salt) = seed.split_at(32);
        Argon2::default()
            .hash_password_into(secret_material, salt, &mut derived)
            .map_err(|e| CoreError::Crypto(format!("key derivation failed: {e}")))?;

        Ok(Self { key: derived })
    }

    pub fn encrypt_str(&self, plaintext: &str) -> CoreResult<String> {
        let key = Key::<Aes256Gcm>::try_from(self.key.as_slice())
            .map_err(|e| CoreError::Crypto(format!("invalid key length: {e}")))?;
        let cipher = Aes256Gcm::new(&key);
        let nonce = Nonce::generate();
        let ciphertext = cipher
            .encrypt(&nonce, plaintext.as_bytes())
            .map_err(|e| CoreError::Crypto(format!("encryption failed: {e}")))?;

        let mut combined = Vec::with_capacity(NONCE_LEN + ciphertext.len());
        combined.extend_from_slice(nonce.as_slice());
        combined.extend_from_slice(&ciphertext);
        Ok(format!("v1:{}", B64.encode(combined)))
    }

    pub fn decrypt_str(&self, encoded: &str) -> CoreResult<String> {
        self.decrypt_zeroizing(encoded).map(|z| z.to_string())
    }

    /// Decrypts a secret into a `Zeroizing<String>` so plaintext memory is wiped on drop.
    pub fn decrypt_zeroizing(&self, encoded: &str) -> CoreResult<Zeroizing<String>> {
        let payload = encoded
            .strip_prefix("v1:")
            .ok_or_else(|| CoreError::Crypto("unsupported ciphertext format".into()))?;
        let raw = B64
            .decode(payload)
            .map_err(|e| CoreError::Crypto(format!("base64 decode failed: {e}")))?;
        if raw.len() <= NONCE_LEN {
            return Err(CoreError::Crypto("ciphertext truncated".into()));
        }

        let (nonce_bytes, ciphertext) = raw.split_at(NONCE_LEN);
        let key = Key::<Aes256Gcm>::try_from(self.key.as_slice())
            .map_err(|e| CoreError::Crypto(format!("invalid key length: {e}")))?;
        let nonce = Nonce::try_from(nonce_bytes)
            .map_err(|e| CoreError::Crypto(format!("invalid nonce: {e}")))?;
        let cipher = Aes256Gcm::new(&key);
        let plaintext = Zeroizing::new(
            cipher
                .decrypt(&nonce, ciphertext)
                .map_err(|e| CoreError::Crypto(format!("decryption failed: {e}")))?,
        );

        let text = String::from_utf8(plaintext.to_vec())
            .map_err(|e| CoreError::Crypto(format!("utf8 decode failed: {e}")))?;
        Ok(Zeroizing::new(text))
    }

    /// Encrypts an arbitrary JSON/byte backup payload with a user-chosen passphrase (Argon2id + AES-256-GCM).
    pub fn encrypt_backup_blob(passphrase: &str, payload: &[u8]) -> CoreResult<String> {
        if passphrase.chars().count() < 6 {
            return Err(CoreError::InvalidInput(
                "Backup passphrase must be at least 6 characters".into(),
            ));
        }
        let mut salt = [0u8; 16];
        rand::rng().fill(&mut salt);
        let mut derived = Zeroizing::new([0u8; 32]);
        Argon2::default()
            .hash_password_into(passphrase.as_bytes(), &salt, &mut derived[..])
            .map_err(|e| CoreError::Crypto(format!("backup KDF failed: {e}")))?;

        let key = Key::<Aes256Gcm>::try_from(derived.as_slice())
            .map_err(|e| CoreError::Crypto(format!("invalid backup key: {e}")))?;
        let cipher = Aes256Gcm::new(&key);
        let nonce = Nonce::generate();
        let ciphertext = cipher
            .encrypt(&nonce, payload)
            .map_err(|e| CoreError::Crypto(format!("backup encryption failed: {e}")))?;

        let env = EncryptedBackupEnvelope {
            version: 1,
            kdf: "argon2id".to_string(),
            salt: B64.encode(salt),
            nonce: B64.encode(nonce.as_slice()),
            ciphertext: B64.encode(ciphertext),
        };
        Ok(serde_json::to_string_pretty(&env)?)
    }

    /// Decrypts a passphrase-protected backup envelope created by `encrypt_backup_blob`.
    pub fn decrypt_backup_blob(passphrase: &str, blob: &str) -> CoreResult<Zeroizing<Vec<u8>>> {
        let env: EncryptedBackupEnvelope = serde_json::from_str(blob)
            .map_err(|e| CoreError::InvalidInput(format!("invalid backup format: {e}")))?;
        if env.version != 1 {
            return Err(CoreError::InvalidInput(format!(
                "unsupported backup version {}",
                env.version
            )));
        }
        if !env.kdf.eq_ignore_ascii_case("argon2id") {
            return Err(CoreError::InvalidInput(format!(
                "unsupported backup KDF '{}'",
                env.kdf
            )));
        }
        let salt = B64
            .decode(&env.salt)
            .map_err(|e| CoreError::Crypto(format!("invalid backup salt: {e}")))?;
        let nonce_raw = B64
            .decode(&env.nonce)
            .map_err(|e| CoreError::Crypto(format!("invalid backup nonce: {e}")))?;
        let ciphertext = B64
            .decode(&env.ciphertext)
            .map_err(|e| CoreError::Crypto(format!("invalid backup ciphertext: {e}")))?;

        let mut derived = Zeroizing::new([0u8; 32]);
        Argon2::default()
            .hash_password_into(passphrase.as_bytes(), &salt, &mut derived[..])
            .map_err(|e| CoreError::Crypto(format!("backup KDF failed: {e}")))?;

        let key = Key::<Aes256Gcm>::try_from(derived.as_slice())
            .map_err(|e| CoreError::Crypto(format!("invalid backup key: {e}")))?;
        let nonce = Nonce::try_from(nonce_raw.as_slice())
            .map_err(|e| CoreError::Crypto(format!("invalid backup nonce length: {e}")))?;
        let cipher = Aes256Gcm::new(&key);
        let plain = cipher.decrypt(&nonce, ciphertext.as_slice()).map_err(|_| {
            CoreError::AuthFailed("Invalid backup passphrase or corrupted file".into())
        })?;
        Ok(Zeroizing::new(plain))
    }
}

fn encode_vault_seed_for_disk(raw: &[u8]) -> CoreResult<Zeroizing<String>> {
    #[cfg(windows)]
    {
        let protected = dpapi_protect(raw)?;
        Ok(Zeroizing::new(format!(
            "{DPAPI_PREFIX}{}",
            B64.encode(protected)
        )))
    }
    #[cfg(not(windows))]
    {
        Ok(Zeroizing::new(B64.encode(raw)))
    }
}

#[cfg(windows)]
mod win_dpapi {
    use crate::error::{CoreError, CoreResult};
    use std::ffi::c_void;
    use std::ptr;
    use zeroize::{Zeroize, Zeroizing};

    #[repr(C)]
    struct DataBlob {
        cb_data: u32,
        pb_data: *mut u8,
    }

    const CRYPTPROTECT_UI_FORBIDDEN: u32 = 0x1;

    #[link(name = "crypt32")]
    unsafe extern "system" {
        fn CryptProtectData(
            p_data_in: *const DataBlob,
            sz_data_descr: *const u16,
            p_optional_entropy: *const DataBlob,
            pv_reserved: *mut c_void,
            p_prompt_struct: *const c_void,
            dw_flags: u32,
            p_data_out: *mut DataBlob,
        ) -> i32;

        fn CryptUnprotectData(
            p_data_in: *const DataBlob,
            ppsz_data_descr: *mut *mut u16,
            p_optional_entropy: *const DataBlob,
            pv_reserved: *mut c_void,
            p_prompt_struct: *const c_void,
            dw_flags: u32,
            p_data_out: *mut DataBlob,
        ) -> i32;
    }

    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn LocalFree(h_mem: *mut c_void) -> *mut c_void;
    }

    pub fn protect(plain: &[u8]) -> CoreResult<Vec<u8>> {
        let mut copy = Zeroizing::new(plain.to_vec());
        let input = DataBlob {
            cb_data: copy.len() as u32,
            pb_data: copy.as_mut_ptr(),
        };
        let mut output = DataBlob {
            cb_data: 0,
            pb_data: ptr::null_mut(),
        };
        let ok = unsafe {
            CryptProtectData(
                &input,
                ptr::null(),
                ptr::null(),
                ptr::null_mut(),
                ptr::null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        };
        if ok == 0 || output.pb_data.is_null() {
            return Err(CoreError::Crypto(
                "Windows DPAPI CryptProtectData failed".into(),
            ));
        }
        let result = unsafe {
            let slice = std::slice::from_raw_parts(output.pb_data, output.cb_data as usize);
            let out = slice.to_vec();
            LocalFree(output.pb_data as *mut c_void);
            out
        };
        Ok(result)
    }

    pub fn unprotect(protected: &[u8]) -> CoreResult<Zeroizing<Vec<u8>>> {
        let mut copy = protected.to_vec();
        let input = DataBlob {
            cb_data: copy.len() as u32,
            pb_data: copy.as_mut_ptr(),
        };
        let mut output = DataBlob {
            cb_data: 0,
            pb_data: ptr::null_mut(),
        };
        let ok = unsafe {
            CryptUnprotectData(
                &input,
                ptr::null_mut(),
                ptr::null(),
                ptr::null_mut(),
                ptr::null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        };
        if ok == 0 || output.pb_data.is_null() {
            return Err(CoreError::Crypto(
                "Windows DPAPI CryptUnprotectData failed (vault belongs to another OS user or machine)".into(),
            ));
        }
        let result = unsafe {
            let slice = std::slice::from_raw_parts_mut(output.pb_data, output.cb_data as usize);
            let out = Zeroizing::new(slice.to_vec());
            slice.zeroize();
            LocalFree(output.pb_data as *mut c_void);
            out
        };
        Ok(result)
    }
}

#[cfg(windows)]
fn dpapi_protect(plain: &[u8]) -> CoreResult<Vec<u8>> {
    win_dpapi::protect(plain)
}

#[cfg(windows)]
fn dpapi_unprotect(protected: &[u8]) -> CoreResult<Zeroizing<Vec<u8>>> {
    win_dpapi::unprotect(protected)
}

#[cfg(not(windows))]
fn dpapi_unprotect(_protected: &[u8]) -> CoreResult<Zeroizing<Vec<u8>>> {
    Err(CoreError::Crypto(
        "DPAPI-protected vault key cannot be opened on non-Windows platform".into(),
    ))
}
