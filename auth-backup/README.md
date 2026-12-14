# auth-backup

Herramienta local para hacer un backup de las cuentas de Google Authenticator:
abre una página en el navegador que lee los QR de **Exportar cuentas** con la
cámara de la Mac (varios QR si la exportación está partida en lotes), junta las
cuentas y las guarda cifradas con GPG (AES-256) en el USB.

Los secretos solo viven en memoria: el navegador los manda por loopback al
servidor local y el servidor escribe directamente el `.gpg` cifrado. Nunca se
escribe texto plano a disco.

## Uso

```bash
python3 ~/config/auth-backup/server.py
```

- Detecta solo el USB externo montado en `/Volumes` y abre el navegador.
- Si el proceso no tiene permiso para escribir en el USB (macOS pide permiso de
  **Volúmenes extraíbles**), guarda el `.gpg` en `~/Downloads` y lo avisa en la
  página para copiarlo después desde Finder.
- Opciones: `--out-dir DIR`, `--fallback-dir DIR`, `--port N`, `--no-open`.

### Flujo en el teléfono (Android)

1. Google Authenticator → menú `⋮` → **Transferir cuentas** → **Exportar cuentas**.
2. Seleccionar todas las cuentas.
3. Mostrar cada QR frente a la cámara de la Mac; la página avisa cuando captura
   uno nuevo, cuántas cuentas trajo y cuántos QR faltan.
4. Si un QR es muy denso y la cámara no lo lee, sacarle una foto y usar
   **Usar imagen…** (o pasar una captura).
5. **Finalizar y cifrar backup** → ingresar la passphrase dos veces.
   La passphrase se guarda en el gestor de contraseñas, no en el USB.
6. El resultado muestra el path del `.gpg`, su SHA-256 y los comandos para
   verificar/descifrar. En el USB también se escribe un `*-LEEME.txt` con las
   instrucciones y el hash.

### Fallback por permisos de macOS

Si al ejecutar `server.py` el USB aparece como no escribible:

- Ajustes del Sistema → Privacidad y Seguridad → Archivos y Carpetas → la app de
  terminal usada → activar **Volúmenes extraíbles** (o darle **Acceso total al
  disco**); o
- dejar que guarde en `~/Downloads` y arrastrar el `.gpg` cifrado y el `LEEME`
  al USB desde Finder.

## Restaurar

```bash
cd /Volumes/NO\ NAME
shasum -a 256 google-authenticator-backup-AAAA-MM-DD.gpg
gpg --decrypt google-authenticator-backup-AAAA-MM-DD.gpg > cuentas.json
```

`cuentas.json` incluye `accounts` (issuer, name, secret Base32, algorithm,
digits, type, counter y `otpauth_uri`) y `batches` (detalle de los QR
capturados). Se puede importar en Aegis, 2FAS, Ente Auth, etc., y borrar el JSON
al terminar. No copiar `cuentas.json` al USB ni a la nube.

## Seguridad

- Quien tenga el `.gpg` + la passphrase puede generar todos los códigos 2FA.
- La passphrase no se guarda en ningún lado; si se pierde, el backup no se puede
  recuperar. Usar 12+ caracteres (idealmente una passphrase larga generada).
- El servidor escucha solo en `127.0.0.1`, usa un token aleatorio por ejecución y
  no expone los secretos por HTTP más allá de la petición local de guardado.
- Si se pierde el USB, rotar las claves 2FA de las cuentas importantes.

## Pruebas

```bash
cd ~/config/auth-backup
tlock node tests/test_decoder.js
tlock python3 -m unittest discover -s tests -v
```

`jsQR.js` es la librería [jsQR](https://github.com/cozmo/jsQR) 1.4.0 (MIT),
incluida localmente para que la página funcione sin internet.
