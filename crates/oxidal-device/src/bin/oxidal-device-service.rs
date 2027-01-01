// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Privileged, local-only device helper. No shell, arbitrary commands or user paths.
//! With `--packs-only` it installs and removes the listed effect packs and
//! refuses every other request, for Linux systems that Oxidal does not manage.
//! @see docs/device-service.md
#[cfg(unix)]
use oxidal_device::{Command, Reply, SOCKET, ipc, packs::Manager};
#[cfg(unix)]
use std::time::Duration;
#[cfg(unix)]
use tokio::net::{UnixListener, UnixStream};

/// /run/oxidal-device is created by systemd, root-owned with a restricted group.
#[cfg(unix)]
fn listen() -> std::io::Result<UnixListener> {
    use std::{fs, io::ErrorKind, os::unix::fs::PermissionsExt};
    match fs::remove_file(SOCKET) {
        Ok(()) => {}
        Err(error) if error.kind() == ErrorKind::NotFound => {}
        Err(error) => return Err(error),
    }
    let listener = UnixListener::bind(SOCKET)?;
    fs::set_permissions(SOCKET, fs::Permissions::from_mode(0o660))?;
    Ok(listener)
}

/// Only root and the daemon's own account may ask for anything.
#[cfg(unix)]
async fn allowed(stream: &UnixStream) -> std::io::Result<bool> {
    let uid = stream.peer_cred()?.uid();
    // DynamicUser is resolved through systemd's NSS provider on each connection.
    let expected = tokio::time::timeout(
        Duration::from_secs(2),
        tokio::process::Command::new("/usr/bin/id")
            .args(["-u", "oxidald"])
            .kill_on_drop(true)
            .output(),
    )
    .await;
    let daemon = match expected {
        Ok(Ok(output)) if output.status.success() => String::from_utf8_lossy(&output.stdout)
            .trim()
            .parse::<u32>()
            .ok(),
        _ => None,
    };
    Ok(uid == 0 || daemon == Some(uid))
}

#[cfg(unix)]
async fn receive(stream: &mut UnixStream) -> Option<Command> {
    match tokio::time::timeout(Duration::from_secs(3), ipc::read(stream)).await {
        Ok(Ok(bytes)) => serde_json::from_slice(&bytes).ok(),
        _ => None,
    }
}

#[cfg(unix)]
async fn send(stream: &mut UnixStream, reply: &Reply) -> Result<(), serde_json::Error> {
    let bytes = serde_json::to_vec(reply)?;
    let _ = tokio::time::timeout(Duration::from_secs(2), ipc::write(stream, &bytes)).await;
    Ok(())
}

#[cfg(unix)]
async fn serve_packs_only() -> Result<(), Box<dyn std::error::Error>> {
    let mut packs = Manager::default();
    let listener = listen()?;
    loop {
        let (mut stream, _) = listener.accept().await?;
        if !allowed(&stream).await? {
            continue;
        }
        let command = receive(&mut stream).await;
        let reply = packs.answer(command).await;
        send(&mut stream, &reply).await?;
    }
}

#[cfg(unix)]
#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    use oxidal_device::{network::Network, storage::Manager as StorageManager};
    let options: Vec<_> = std::env::args_os().skip(1).collect();
    let packs_only = match options.as_slice() {
        [] => false,
        [option] if option == "--packs-only" => true,
        _ => return Err("Usage: oxidal-device-service [--packs-only]".into()),
    };
    if !cfg!(target_os = "linux") {
        return Err("Device helper requires Linux".into());
    }
    if packs_only {
        return serve_packs_only().await;
    }
    let mut network = Network::default();
    let public_network = oxidal_device::public_network::Readback::default();
    let mut packs = Manager::default();
    let storage = StorageManager::default();
    let mut power_guard = oxidal_device::power::PowerGuard::default();
    network.recover().await?;
    let listener = listen()?;
    let mut tick = tokio::time::interval(Duration::from_secs(1));
    loop {
        tokio::select! {
            _=tick.tick()=>{if !power_guard.accepted() {network.tick().await;}},
            accepted=listener.accept()=>{
                let (mut stream,_)=accepted?;
                if !allowed(&stream).await? {continue;}
                let command=receive(&mut stream).await;
                if command.as_ref().is_some_and(|command| power_guard.blocks(command)) {
                    let reply=Reply{state:None,packs:None,storage:None,secret:None,error:Some("A system power request is already accepted".into())};
                    send(&mut stream,&reply).await?;
                    continue;
                }
                let power = match &command {
                    Some(Command::Power { action }) => Some((*action,None)),
                    Some(Command::RestartStorage { expected_mode }) => Some((oxidal_device::PowerAction::Reboot,Some(*expected_mode))),
                    _ => None,
                };
                if let Some((action,expected_mode)) = power {
                    let reply=match network.status(false).await {
                        Ok(state)=> {
                            let queued = expected_mode.map(|mode| (mode,storage.state()));
                            match power_guard.admit(&state,packs.busy().await,queued.as_ref().map(|(mode,state)|(*mode,state))) {
                                Ok(())=>Reply{state:Some(oxidal_device::NetworkState{message:"System power request accepted; unsaved edits will be lost".into(),..state}),packs:None,storage:None,secret:None,error:None},
                                Err(error)=>Reply{state:None,packs:None,storage:None,secret:None,error:Some(error.into())},
                            }
                        },
                        _=>Reply{state:None,packs:None,storage:None,secret:None,error:Some("Finish network recovery before a system power request".into())}
                    };
                    let accepted=reply.error.is_none();
                    let sent=tokio::time::timeout(Duration::from_secs(2),ipc::write(&mut stream,&serde_json::to_vec(&reply)?)).await;
                    if accepted && matches!(sent,Ok(Ok(()))) {
                        power_guard.mark_accepted();
                        tokio::time::sleep(Duration::from_secs(2)).await;
                        if oxidal_device::power::request(action).await.is_err() {
                            power_guard.dispatch_failed();
                            eprintln!("System power request failed");
                        }
                    }
                    continue;
                }
                if matches!(&command,Some(Command::StorageStatus{}|Command::Storage{..})) {
                    let result=match command {
                        Some(Command::StorageStatus{})=>Ok(storage.state()),
                        Some(Command::Storage{mode})=>storage.set(mode),
                        _=>unreachable!(),
                    };
                    let reply=match result {
                        Ok(state)=>Reply{state:None,packs:None,storage:Some(state),secret:None,error:None},
                        Err(error)=>Reply{state:None,packs:None,storage:None,secret:None,error:Some(error.into())},
                    };
                    send(&mut stream,&reply).await?;
                    continue;
                }
                if matches!(&command,Some(Command::WifiPassword{..}|Command::SignInPassword{})) {
                    let result=match command {
                        Some(Command::WifiPassword{uuid})=>network.password(&uuid).await,
                        _=>oxidal_device::sign_in::password(),
                    };
                    let reply=match result {
                        Ok(secret)=>Reply{secret:Some(secret),..Default::default()},
                        Err(error)=>Reply{error:Some(error.into()),..Default::default()},
                    };
                    send(&mut stream,&reply).await?;
                    continue;
                }
                let changing=matches!(&command,Some(Command::Join{..}|Command::JoinOpen{..}|Command::Connect{..}|Command::Hotspot{..}|Command::HotspotRadio{..}|Command::Policy{..}));
                if matches!(&command,Some(Command::Packs{}|Command::Pack{..})) {
                    let reply=packs.answer(command).await;
                    send(&mut stream,&reply).await?;
                    continue;
                }
                let mut result=match command {
                    Some(command) if changing=>network.begin(&command).await,
                    Some(command)=>network.command(command).await,
                    None=>Err("Invalid device request"),
                };
                if let Ok(state) = &mut result {
                    public_network.enrich(state).await;
                }
                let activate=changing && result.is_ok();
                let reply=match result {Ok(state)=>Reply{state:Some(state),packs:None,storage:None,secret:None,error:None},Err(error)=>Reply{state:None,packs:None,storage:None,secret:None,error:Some(error.into())}};
                send(&mut stream,&reply).await?;
                if activate {
                    // Let the browser receive instructions before changing its network link.
                    tokio::time::sleep(Duration::from_secs(2)).await;
                    network.activate().await;
                }
            }
        }
    }
}
#[cfg(not(unix))]
fn main() {
    eprintln!("Device helper requires Linux");
    std::process::exit(1);
}
