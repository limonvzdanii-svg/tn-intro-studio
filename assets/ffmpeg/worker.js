import { CORE_URL, FFMessageType } from "./const.js";
import {
  ERROR_UNKNOWN_MESSAGE_TYPE,
  ERROR_NOT_LOADED,
  ERROR_IMPORT_FAILURE
} from "./errors.js";

let ffmpegCore;

const load = async ({ coreURL: inputCoreURL, wasmURL: inputWasmURL, workerURL: inputWorkerURL }) => {
  const first = !ffmpegCore;
  let coreURL = inputCoreURL;

  try {
    if (!coreURL) coreURL = CORE_URL;
    importScripts(coreURL);
  } catch {
    if (!coreURL || coreURL === CORE_URL) {
      coreURL = CORE_URL.replace("/umd/", "/esm/");
    }
    self.createFFmpegCore = (await import(/* @vite-ignore */ coreURL)).default;
    if (!self.createFFmpegCore) throw ERROR_IMPORT_FAILURE;
  }

  const wasmURL = inputWasmURL || coreURL.replace(/\.js$/g, ".wasm");
  const workerURL = inputWorkerURL || coreURL.replace(/\.js$/g, ".worker.js");

  ffmpegCore = await self.createFFmpegCore({
    mainScriptUrlOrBlob: `${coreURL}#${btoa(JSON.stringify({ wasmURL, workerURL }))}`
  });

  ffmpegCore.setLogger(data => self.postMessage({ type: FFMessageType.LOG, data }));
  ffmpegCore.setProgress(data => self.postMessage({ type: FFMessageType.PROGRESS, data }));
  return first;
};

const exec = ({ args, timeout = -1 }) => {
  ffmpegCore.setTimeout(timeout);
  ffmpegCore.exec(...args);
  const ret = ffmpegCore.ret;
  ffmpegCore.reset();
  return ret;
};

const ffprobe = ({ args, timeout = -1 }) => {
  ffmpegCore.setTimeout(timeout);
  ffmpegCore.ffprobe(...args);
  const ret = ffmpegCore.ret;
  ffmpegCore.reset();
  return ret;
};

const writeFile = ({ path, data }) => {
  ffmpegCore.FS.writeFile(path, data);
  return true;
};

const readFile = ({ path, encoding }) =>
  ffmpegCore.FS.readFile(path, { encoding });

const deleteFile = ({ path }) => { ffmpegCore.FS.unlink(path); return true; };
const rename = ({ oldPath, newPath }) => { ffmpegCore.FS.rename(oldPath, newPath); return true; };
const createDir = ({ path }) => { ffmpegCore.FS.mkdir(path); return true; };

const listDir = ({ path }) => {
  return ffmpegCore.FS.readdir(path).map(name => {
    const stat = ffmpegCore.FS.stat(`${path}/${name}`);
    return { name, isDir: ffmpegCore.FS.isDir(stat.mode) };
  });
};

const deleteDir = ({ path }) => { ffmpegCore.FS.rmdir(path); return true; };

const mount = ({ fsType, options, mountPoint }) => {
  const fs = ffmpegCore.FS.filesystems[fsType];
  if (!fs) return false;
  ffmpegCore.FS.mount(fs, options, mountPoint);
  return true;
};

const unmount = ({ mountPoint }) => { ffmpegCore.FS.unmount(mountPoint); return true; };

self.onmessage = async ({ data: { id, type, data } }) => {
  const transfers = [];
  let result;
  try {
    if (type !== FFMessageType.LOAD && !ffmpegCore) throw ERROR_NOT_LOADED;

    switch (type) {
      case FFMessageType.LOAD: result = await load(data); break;
      case FFMessageType.EXEC: result = exec(data); break;
      case FFMessageType.FFPROBE: result = ffprobe(data); break;
      case FFMessageType.WRITE_FILE: result = writeFile(data); break;
      case FFMessageType.READ_FILE: result = readFile(data); break;
      case FFMessageType.DELETE_FILE: result = deleteFile(data); break;
      case FFMessageType.RENAME: result = rename(data); break;
      case FFMessageType.CREATE_DIR: result = createDir(data); break;
      case FFMessageType.LIST_DIR: result = listDir(data); break;
      case FFMessageType.DELETE_DIR: result = deleteDir(data); break;
      case FFMessageType.MOUNT: result = mount(data); break;
      case FFMessageType.UNMOUNT: result = unmount(data); break;
      default: throw ERROR_UNKNOWN_MESSAGE_TYPE;
    }
  } catch (error) {
    self.postMessage({
      id,
      type: FFMessageType.ERROR,
      data: error?.toString?.() || String(error)
    });
    return;
  }

  if (result instanceof Uint8Array) transfers.push(result.buffer);
  self.postMessage({ id, type, data: result }, transfers);
};
