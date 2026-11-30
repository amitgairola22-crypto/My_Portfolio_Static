( function ( factory ) {
	const api = factory();

	if ( typeof module === 'object' && module.exports ) {
		module.exports = api;
	}

	if ( typeof window !== 'undefined' && window.olpoSandboxProjectBridge ) {
		try {
			api.createProjectBridge( window.olpoSandboxProjectBridge ).start();
		} catch ( error ) {
			// Invalid or incomplete host configuration intentionally fails closed.
			if (
				window.console &&
				typeof window.console.error === 'function'
			) {
				window.console.error(
					'The Ollie project bridge is unavailable.'
				);
			}
		}
	}
} )( function () {
	'use strict';

	const CHANNEL = 'ollie-sandbox';
	const VERSION = 1;
	const CAPABILITIES = Object.freeze( [
		'project.import',
		'project.export',
	] );
	const MAXIMUM_BYTES = 32 * 1024 * 1024;
	const ZIP_SIGNATURES = new Set( [ '504b0304', '504b0506', '504b0708' ] );

	class BridgeError extends Error {
		constructor( code, message ) {
			super( message );
			this.name = 'BridgeError';
			this.code = code;
		}
	}

	function isRecord( value ) {
		return (
			!! value && typeof value === 'object' && ! Array.isArray( value )
		);
	}

	function hasExactKeys( value, keys ) {
		return (
			isRecord( value ) &&
			Object.keys( value ).sort().join( ',' ) ===
				[ ...keys ].sort().join( ',' )
		);
	}

	function isSafeToken( value, maximum = 128 ) {
		return (
			typeof value === 'string' &&
			value.length > 0 &&
			value.length <= maximum &&
			/^[A-Za-z0-9._:-]+$/.test( value )
		);
	}

	function isExactHttpOrigin( value ) {
		if ( typeof value !== 'string' || ! value ) {
			return false;
		}
		try {
			const parsed = new URL( value );
			return (
				( parsed.protocol === 'http:' ||
					parsed.protocol === 'https:' ) &&
				parsed.origin === value
			);
		} catch ( error ) {
			return false;
		}
	}

	function zipMagicIsValid( data ) {
		if ( ! ( data instanceof ArrayBuffer ) || data.byteLength < 4 ) {
			return false;
		}
		const hex = Array.from( new Uint8Array( data, 0, 4 ) )
			.map( ( byte ) => byte.toString( 16 ).padStart( 2, '0' ) )
			.join( '' );
		return ZIP_SIGNATURES.has( hex );
	}

	function readEditorChangeState( windowObject ) {
		const data = windowObject.wp?.data;
		if ( ! data || typeof data.select !== 'function' ) {
			return null;
		}

		try {
			const editor = data.select( 'core/editor' );
			const core = data.select( 'core' );
			const dirtyEntitySelector =
				typeof core?.__experimentalGetDirtyEntityRecords === 'function'
					? core.__experimentalGetDirtyEntityRecords
					: core?.getDirtyEntityRecords;
			if (
				! editor ||
				! core ||
				typeof editor.isEditedPostDirty !== 'function' ||
				typeof dirtyEntitySelector !== 'function'
			) {
				return null;
			}

			const editedPostDirty = editor.isEditedPostDirty();
			const changedContent =
				typeof editor.hasChangedContent === 'function'
					? editor.hasChangedContent()
					: false;
			const dirtyEntities = dirtyEntitySelector.call( core );
			if (
				typeof editedPostDirty !== 'boolean' ||
				typeof changedContent !== 'boolean' ||
				! Array.isArray( dirtyEntities )
			) {
				return null;
			}

			return {
				dirty:
					editedPostDirty ||
					changedContent ||
					dirtyEntities.length > 0,
			};
		} catch ( error ) {
			// Data stores can be temporarily unavailable while an editor boots.
			return null;
		}
	}

	function validateConfig( raw, windowObject ) {
		if ( ! isRecord( raw ) || ! isExactHttpOrigin( raw.parentOrigin ) ) {
			throw new BridgeError(
				'configuration_error',
				'An exact trusted parent origin is required.'
			);
		}
		if (
			! isSafeToken( raw.bridgeNonce, 256 ) ||
			raw.bridgeNonce.length < 8
		) {
			throw new BridgeError(
				'configuration_error',
				'A valid bridge nonce is required.'
			);
		}
		if ( ! isSafeToken( raw.pluginVersion, 64 ) ) {
			throw new BridgeError(
				'configuration_error',
				'The plugin version is invalid.'
			);
		}
		if (
			! isSafeToken( raw.ajaxNonce, 128 ) ||
			! isSafeToken( raw.exportAction, 64 ) ||
			! isSafeToken( raw.importAction, 64 )
		) {
			throw new BridgeError(
				'configuration_error',
				'The WordPress bridge configuration is invalid.'
			);
		}

		let ajaxUrl;
		try {
			ajaxUrl = new URL( raw.ajaxUrl, windowObject.location.href );
		} catch ( error ) {
			throw new BridgeError(
				'configuration_error',
				'The WordPress endpoint is invalid.'
			);
		}
		if (
			! [ 'http:', 'https:' ].includes( ajaxUrl.protocol ) ||
			ajaxUrl.origin !== windowObject.location.origin
		) {
			throw new BridgeError(
				'configuration_error',
				'The WordPress endpoint must be same-origin.'
			);
		}

		const maximumBytes = Number( raw.maximumBytes );
		const timeoutMs = Number( raw.timeoutMs );
		if (
			! Number.isSafeInteger( maximumBytes ) ||
			maximumBytes < 1 ||
			maximumBytes > MAXIMUM_BYTES
		) {
			throw new BridgeError(
				'configuration_error',
				'The project size limit is invalid.'
			);
		}

		return {
			parentOrigin: raw.parentOrigin,
			bridgeNonce: raw.bridgeNonce,
			pluginVersion: raw.pluginVersion,
			ajaxUrl: ajaxUrl.href,
			ajaxNonce: raw.ajaxNonce,
			exportAction: raw.exportAction,
			importAction: raw.importAction,
			maximumBytes,
			timeoutMs: Number.isFinite( timeoutMs )
				? Math.max( 1000, Math.min( 900000, timeoutMs ) )
				: 600000,
		};
	}

	function validateImportParams( value, maximumBytes ) {
		if ( ! hasExactKeys( value, [ 'data', 'byteLength', 'fileName' ] ) ) {
			throw new BridgeError(
				'invalid_params',
				'Invalid project import parameters.'
			);
		}
		if (
			typeof value.fileName !== 'string' ||
			value.fileName.length < 7 ||
			value.fileName.length > 255 ||
			! value.fileName.toLowerCase().endsWith( '.ollie' ) ||
			/[\\/\0]/.test( value.fileName ) ||
			! Number.isSafeInteger( value.byteLength ) ||
			value.byteLength < 1 ||
			value.byteLength > maximumBytes ||
			! ( value.data instanceof ArrayBuffer ) ||
			value.data.byteLength !== value.byteLength ||
			! zipMagicIsValid( value.data )
		) {
			throw new BridgeError(
				'invalid_params',
				'The Ollie project bytes are invalid.'
			);
		}
		return value;
	}

	function createProjectBridge( rawConfig, dependencies = {} ) {
		const windowObject = dependencies.windowObject || window;
		const fetcher =
			dependencies.fetcher || windowObject.fetch.bind( windowObject );
		const FormDataClass =
			dependencies.FormDataClass || windowObject.FormData;
		const BlobClass = dependencies.BlobClass || windowObject.Blob;
		const AbortControllerClass =
			dependencies.AbortControllerClass || windowObject.AbortController;
		const delay =
			dependencies.delay ||
			( ( milliseconds ) =>
				new Promise( ( resolve ) =>
					windowObject.setTimeout( resolve, milliseconds )
				) );
		const config = validateConfig( rawConfig, windowObject );
		const hostWindow = windowObject.top;
		if ( ! hostWindow || hostWindow === windowObject ) {
			throw new BridgeError(
				'host_unavailable',
				'The project bridge requires a top-level host window.'
			);
		}

		let port = null;
		let retryTimer = null;
		let expiryTimer = null;
		let unsubscribeDirty = null;
		let autoSaveTimer = null;
		let saveInFlight = null;
		let dirtyRequestSequence = 0;
		let disposed = false;
		const activeRequests = new Set();

		const clearHandshake = () => {
			if ( retryTimer !== null ) {
				windowObject.clearInterval( retryTimer );
				retryTimer = null;
			}
			if ( expiryTimer !== null ) {
				windowObject.clearTimeout( expiryTimer );
				expiryTimer = null;
			}
			windowObject.removeEventListener( 'message', onWindowMessage );
		};

		const sendHello = () => {
			if ( disposed || port ) {
				return;
			}
			hostWindow.postMessage(
				{
					channel: CHANNEL,
					version: VERSION,
					type: 'bridge.hello',
					nonce: config.bridgeNonce,
					pluginVersion: config.pluginVersion,
					capabilities: [ ...CAPABILITIES ],
				},
				config.parentOrigin
			);
		};

		const stopDirtyReporting = () => {
			if ( autoSaveTimer !== null ) {
				windowObject.clearTimeout( autoSaveTimer );
				autoSaveTimer = null;
			}
			if ( typeof unsubscribeDirty === 'function' ) {
				unsubscribeDirty();
			}
			unsubscribeDirty = null;
		};

		const reportDirty = () => {
			if ( disposed || ! port ) {
				return;
			}
			dirtyRequestSequence++;
			port.postMessage( {
				channel: CHANNEL,
				version: VERSION,
				type: 'request',
				id: `dirty-${ Date.now().toString(
					36
				) }-${ dirtyRequestSequence.toString( 36 ) }`,
				method: 'sandbox.reportDirty',
				params: { dirty: true },
			} );
		};

		const saveEditorChanges = async () => {
			if ( saveInFlight ) return saveInFlight;
			saveInFlight = ( async () => {
				const initial = readEditorChangeState( windowObject );
				if ( initial === null ) return false;
				if ( ! initial.dirty ) return true;

				const data = windowObject.wp?.data;
				if ( ! data || typeof data.dispatch !== 'function' ) return false;
				try {
					let attempted = false;
					const core = data.select( 'core' );
					const dirtyEntitySelector =
						typeof core?.__experimentalGetDirtyEntityRecords ===
						'function'
							? core.__experimentalGetDirtyEntityRecords
							: core?.getDirtyEntityRecords;
					const dirtyEntities =
						typeof dirtyEntitySelector === 'function'
							? dirtyEntitySelector.call( core )
							: [];
					const editorDispatch = data.dispatch( 'core/editor' );
					if ( typeof editorDispatch?.savePost === 'function' ) {
						attempted = true;
						await editorDispatch.savePost();
					}
					const coreDispatch = data.dispatch( 'core' );
					if (
						typeof coreDispatch?.saveEditedEntityRecord ===
							'function' &&
						Array.isArray( dirtyEntities )
					) {
						for ( const entity of dirtyEntities ) {
							if (
								! isRecord( entity ) ||
								typeof entity.kind !== 'string' ||
								typeof entity.name !== 'string' ||
								( typeof entity.key !== 'string' &&
									typeof entity.key !== 'number' )
							) {
								continue;
							}
							attempted = true;
							await coreDispatch.saveEditedEntityRecord(
								entity.kind,
								entity.name,
								entity.key
							);
						}
					}
					if ( ! attempted ) return false;

					for ( let attempt = 0; attempt < 20; attempt++ ) {
						const current = readEditorChangeState( windowObject );
						if ( current !== null && ! current.dirty ) return true;
						if ( attempt < 19 ) await delay( 100 );
					}
					return false;
				} catch ( error ) {
					return false;
				}
			} )();
			try {
				return await saveInFlight;
			} finally {
				saveInFlight = null;
			}
		};

		const scheduleAutoSave = () => {
			if ( autoSaveTimer !== null ) {
				windowObject.clearTimeout( autoSaveTimer );
			}
			autoSaveTimer = windowObject.setTimeout( () => {
				autoSaveTimer = null;
				void saveEditorChanges();
			}, 1500 );
		};

		const inspectEditorChanges = () => {
			const state = readEditorChangeState( windowObject );
			if ( state === null ) {
				return;
			}
			if ( state.dirty ) {
				reportDirty();
				scheduleAutoSave();
			}
		};

		const scheduleEditorInspection = () => {
			if ( disposed || ! port ) {
				return;
			}
			// Report synchronously so an edit racing a host save/export advances
			// its dirty generation before that operation can clear the warning.
			// WordPress subscriptions are the natural bound; clean states and
			// non-editor stores never emit a bridge message.
			inspectEditorChanges();
		};

		const startDirtyReporting = () => {
			const data = windowObject.wp?.data;
			if ( ! data || typeof data.subscribe !== 'function' ) {
				return;
			}
			unsubscribeDirty = data.subscribe( scheduleEditorInspection );
			const initial = readEditorChangeState( windowObject );
			if ( initial?.dirty ) {
				reportDirty();
				scheduleAutoSave();
			}
		};

		const sendFailure = ( requestPort, id, error ) => {
			const known = error instanceof BridgeError;
			requestPort.postMessage( {
				channel: CHANNEL,
				version: VERSION,
				type: 'response',
				id,
				ok: false,
				error: {
					code:
						known && isSafeToken( error.code, 64 )
							? error.code
							: 'request_failed',
					message: ( known
						? error.message
						: 'The project request failed.'
					).slice( 0, 512 ),
				},
			} );
		};

		const parseAjaxError = async ( response, fallback ) => {
			try {
				const body = await response.json();
				if (
					isRecord( body ) &&
					body.success === false &&
					isRecord( body.data ) &&
					isSafeToken( body.data.code, 64 ) &&
					typeof body.data.message === 'string'
				) {
					return new BridgeError(
						body.data.code,
						body.data.message.slice( 0, 512 )
					);
				}
			} catch ( error ) {
				// The endpoint may have returned an HTML/PHP error; keep it private.
			}
			return new BridgeError( 'wordpress_request_failed', fallback );
		};

		const requestWordPress = async ( body ) => {
			const controller = AbortControllerClass
				? new AbortControllerClass()
				: null;
			const timer = controller
				? windowObject.setTimeout(
						() => controller.abort(),
						config.timeoutMs
				  )
				: null;
			try {
				return await fetcher( config.ajaxUrl, {
					method: 'POST',
					credentials: 'same-origin',
					body,
					...( controller ? { signal: controller.signal } : {} ),
				} );
			} catch ( error ) {
				throw new BridgeError(
					'wordpress_unavailable',
					'WordPress did not complete the project request.'
				);
			} finally {
				if ( timer !== null ) {
					windowObject.clearTimeout( timer );
				}
			}
		};

		const waitForImportEditorState = async () => {
			const maximumAttempts = 40;
			for ( let attempt = 0; attempt < maximumAttempts; attempt++ ) {
				const state = readEditorChangeState( windowObject );
				if ( state !== null ) {
					return state;
				}
				if ( attempt + 1 < maximumAttempts ) {
					await delay( 250 );
				}
			}
			throw new BridgeError(
				'editor_state_unavailable',
				'WordPress could not confirm that its editor is ready for import.'
			);
		};

		const exportProject = async ( params ) => {
			if ( ! hasExactKeys( params, [] ) ) {
				throw new BridgeError(
					'invalid_params',
					'Project export does not accept parameters.'
				);
			}
			const editorState = readEditorChangeState( windowObject );
			const warnings = [];
			if ( editorState === null ) {
				warnings.push(
					'Open editor changes could not be checked and may not be included in this snapshot.'
				);
			}
			const editorChangesSaved = editorState?.dirty
				? await saveEditorChanges()
				: editorState !== null;
			if ( editorState?.dirty && ! editorChangesSaved ) {
				warnings.push(
					'Open editor changes could not be saved; the latest saved WordPress state was exported.'
				);
			}
			const form = new FormDataClass();
			form.append( 'action', config.exportAction );
			form.append( '_ajax_nonce', config.ajaxNonce );
			const response = await requestWordPress( form );
			if ( ! response.ok ) {
				throw await parseAjaxError(
					response,
					'WordPress could not export this project.'
				);
			}
			const contentType = ( response.headers.get( 'content-type' ) || '' )
				.split( ';', 1 )[ 0 ]
				.toLowerCase();
			if (
				contentType !== 'application/zip' &&
				contentType !== 'application/octet-stream'
			) {
				throw new BridgeError(
					'invalid_export',
					'WordPress returned an invalid project response.'
				);
			}
			const data = await response.arrayBuffer();
			if (
				data.byteLength < 1 ||
				data.byteLength > config.maximumBytes ||
				! zipMagicIsValid( data )
			) {
				throw new BridgeError(
					'invalid_export',
					'WordPress returned invalid project bytes.'
				);
			}
			let fileName =
				response.headers.get( 'x-ollie-file-name' ) ||
				'ollie-project.ollie';
			if (
				! /^[A-Za-z0-9][A-Za-z0-9._-]{0,247}\.ollie$/i.test( fileName )
			) {
				fileName = 'ollie-project.ollie';
			}
			const warningCountHeader =
				response.headers.get( 'x-ollie-export-warning-count' ) || '0';
			const warningCount = /^[0-9]{1,3}$/.test( warningCountHeader )
				? Math.min( 100, Number( warningCountHeader ) )
				: 0;
			if ( warningCount > 0 ) {
				warnings.push(
					warningCount === 1
						? 'Some incompatible content was omitted, but the snapshot was created successfully.'
						: `${ warningCount } groups of incompatible content were omitted, but the snapshot was created successfully.`
				);
			}
			return {
				fileName,
				contentType: 'application/zip',
				data,
				warnings,
				editorChangesSaved,
			};
		};

		const importProject = async ( params ) => {
			const project = validateImportParams( params, config.maximumBytes );
			const editorState = await waitForImportEditorState();
			if ( editorState.dirty ) {
				throw new BridgeError(
					'unsaved_wordpress_changes',
					'Save your changes in WordPress before importing this project.'
				);
			}
			const form = new FormDataClass();
			form.append( 'action', config.importAction );
			form.append( '_ajax_nonce', config.ajaxNonce );
			form.append(
				'project',
				new BlobClass( [ project.data ], { type: 'application/zip' } ),
				project.fileName
			);
			const response = await requestWordPress( form );
			if ( ! response.ok ) {
				throw await parseAjaxError(
					response,
					'WordPress could not import this project.'
				);
			}

			let body;
			try {
				body = await response.json();
			} catch ( error ) {
				throw new BridgeError(
					'invalid_import_response',
					'WordPress returned an invalid import response.'
				);
			}
			if ( body?.success === false ) {
				if (
					isRecord( body.data ) &&
					isSafeToken( body.data.code, 64 ) &&
					typeof body.data.message === 'string'
				) {
					throw new BridgeError(
						body.data.code,
						body.data.message.slice( 0, 512 )
					);
				}
				throw new BridgeError(
					'import_failed',
					'WordPress rejected the project.'
				);
			}
			if (
				! isRecord( body ) ||
				body.success !== true ||
				! isRecord( body.data ) ||
				body.data.imported !== true ||
				! Array.isArray( body.data.warnings ) ||
				body.data.warnings.length > 100 ||
				! body.data.warnings.every(
					( warning ) =>
						typeof warning === 'string' && warning.length <= 1000
				)
			) {
				throw new BridgeError(
					'invalid_import_response',
					'WordPress returned an invalid import response.'
				);
			}
			return { imported: true, warnings: body.data.warnings };
		};

		const onPortMessage = ( event ) => {
			const request = event.data;
			if (
				! hasExactKeys( request, [
					'channel',
					'version',
					'type',
					'id',
					'method',
					'params',
				] ) ||
				request.channel !== CHANNEL ||
				request.version !== VERSION ||
				request.type !== 'request' ||
				! isSafeToken( request.id, 128 ) ||
				! isSafeToken( request.method, 128 )
			) {
				return;
			}
			if ( activeRequests.has( request.id ) ) {
				sendFailure(
					port,
					request.id,
					new BridgeError(
						'duplicate_request',
						'This project request is already running.'
					)
				);
				return;
			}

			activeRequests.add( request.id );
			let operation;
			if ( request.method === 'project.export' ) {
				operation = exportProject( request.params );
			} else if ( request.method === 'project.import' ) {
				operation = importProject( request.params );
			} else {
				operation = Promise.reject(
					new BridgeError(
						'method_not_found',
						'Unsupported RPC method.'
					)
				);
			}

			operation
				.then( ( result ) => {
					const message = {
						channel: CHANNEL,
						version: VERSION,
						type: 'response',
						id: request.id,
						ok: true,
						result,
					};
					if ( request.method === 'project.export' ) {
						port.postMessage( message, [ result.data ] );
					} else {
						port.postMessage( message );
					}
				} )
				.catch( ( error ) => sendFailure( port, request.id, error ) )
				.finally( () => activeRequests.delete( request.id ) );
		};

		function onWindowMessage( event ) {
			if (
				disposed ||
				port ||
				event.source !== hostWindow ||
				event.origin !== config.parentOrigin ||
				! hasExactKeys( event.data, [
					'channel',
					'version',
					'type',
					'sessionId',
				] ) ||
				event.data.channel !== CHANNEL ||
				event.data.version !== VERSION ||
				event.data.type !== 'bridge.connect' ||
				! isSafeToken( event.data.sessionId, 128 ) ||
				! event.ports ||
				event.ports.length !== 1
			) {
				return;
			}

			const candidate = event.ports[ 0 ];
			if (
				! candidate ||
				typeof candidate.addEventListener !== 'function' ||
				typeof candidate.postMessage !== 'function'
			) {
				return;
			}
			port = candidate;
			clearHandshake();
			port.addEventListener( 'message', onPortMessage );
			if ( typeof port.start === 'function' ) {
				port.start();
			}
			startDirtyReporting();
		}

		return {
			start() {
				if ( disposed || port || retryTimer !== null ) {
					return;
				}
				windowObject.addEventListener( 'message', onWindowMessage );
				sendHello();
				retryTimer = windowObject.setInterval( sendHello, 750 );
				expiryTimer = windowObject.setTimeout(
					clearHandshake,
					config.timeoutMs
				);
			},
			dispose() {
				if ( disposed ) {
					return;
				}
				disposed = true;
				clearHandshake();
				stopDirtyReporting();
				if ( port ) {
					port.removeEventListener?.( 'message', onPortMessage );
					port.close?.();
					port = null;
				}
				activeRequests.clear();
			},
		};
	}

	return {
		BridgeError,
		createProjectBridge,
		isExactHttpOrigin,
		validateConfig,
		validateImportParams,
		readEditorChangeState,
		zipMagicIsValid,
	};
} );
