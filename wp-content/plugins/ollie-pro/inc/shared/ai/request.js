import apiFetch from '@wordpress/api-fetch';

export const AI_OPERATIONS = Object.freeze( {
	CONTENT_GENERATE: 'generate_copy',
	CONTENT_REWRITE: 'rewrite_text',
} );

const SANDBOX_CHANNEL = 'ollie-sandbox';
const SANDBOX_VERSION = 1;
const SANDBOX_REQUEST_TYPE = 'ai.request';
const SANDBOX_RESPONSE_TYPE = 'ai.response';
const DEFAULT_TIMEOUT_MS = 30000;
const SANDBOX_MAX_CONCURRENT_REQUESTS = 2;

let sandboxRequestsInFlight = 0;
const sandboxRequestQueue = [];

const ABILITY_PATHS = Object.freeze( {
	[ AI_OPERATIONS.CONTENT_GENERATE ]:
		'/wp-abilities/v1/abilities/ollie/content-generate/run',
	[ AI_OPERATIONS.CONTENT_REWRITE ]:
		'/wp-abilities/v1/abilities/ollie/content-rewrite/run',
} );

function isPlainObject( value ) {
	return !! value && typeof value === 'object' && ! Array.isArray( value );
}

function createError( code, message ) {
	const error = new Error( message );
	error.code = code;
	return error;
}

function sandboxErrorMessage( code, message ) {
	if ( message && message !== code ) {
		return message;
	}

	const messages = {
		concurrency_limited:
			'Ollie AI is finishing another request. Please try again in a moment.',
		rate_limited:
			'Ollie AI has received too many requests. Please wait a moment and try again.',
		ai_quota_exhausted:
			'This sandbox has used all of its available AI credits.',
		ai_temporarily_disabled:
			'Ollie AI is temporarily unavailable. Please try again later.',
	};

	return messages[ code ] || message || 'The Ollie AI request failed.';
}

function drainSandboxRequestQueue() {
	while (
		sandboxRequestsInFlight < SANDBOX_MAX_CONCURRENT_REQUESTS &&
		sandboxRequestQueue.length > 0
	) {
		const queued = sandboxRequestQueue.shift();
		sandboxRequestsInFlight++;

		let request;
		try {
			request = queued.run();
		} catch ( error ) {
			request = Promise.reject( error );
		}

		Promise.resolve( request )
			.then( queued.resolve, queued.reject )
			.finally( () => {
				sandboxRequestsInFlight--;
				drainSandboxRequestQueue();
			} );
	}
}

function enqueueSandboxRequest( run ) {
	return new Promise( ( resolve, reject ) => {
		sandboxRequestQueue.push( { run, resolve, reject } );
		drainSandboxRequestQueue();
	} );
}

function createRequestId( windowObject = window ) {
	const cryptoApi = windowObject.crypto;

	if ( cryptoApi?.randomUUID ) {
		return cryptoApi.randomUUID();
	}

	const bytes = new Uint8Array( 16 );
	if ( cryptoApi?.getRandomValues ) {
		cryptoApi.getRandomValues( bytes );
	} else {
		// A request ID is a correlation value, not a credential. This fallback
		// preserves the UUID contract in older embedded browsers.
		for ( let index = 0; index < bytes.length; index++ ) {
			bytes[ index ] = Math.floor( Math.random() * 256 );
		}
	}

	bytes[ 6 ] = ( bytes[ 6 ] % 16 ) + 64;
	bytes[ 8 ] = ( bytes[ 8 ] % 64 ) + 128;

	const hex = Array.from( bytes, ( byte ) =>
		byte.toString( 16 ).padStart( 2, '0' )
	).join( '' );
	return `${ hex.slice( 0, 8 ) }-${ hex.slice( 8, 12 ) }-${ hex.slice(
		12,
		16
	) }-${ hex.slice( 16, 20 ) }-${ hex.slice( 20 ) }`;
}

function isExactHttpOrigin( origin ) {
	if ( typeof origin !== 'string' || ! origin ) {
		return false;
	}

	try {
		const parsed = new URL( origin );
		return (
			[ 'http:', 'https:' ].includes( parsed.protocol ) &&
			parsed.origin === origin
		);
	} catch {
		return false;
	}
}

function validateOutput( operation, output ) {
	if ( ! isPlainObject( output ) ) {
		return false;
	}

	if ( operation === AI_OPERATIONS.CONTENT_GENERATE ) {
		return typeof output.content === 'string';
	}

	if ( operation === AI_OPERATIONS.CONTENT_REWRITE ) {
		return typeof output.variation === 'string';
	}

	return false;
}

export function requestFromSandbox(
	operation,
	input,
	config,
	windowObject = window
) {
	const parentOrigin = config?.parentOrigin;
	if ( ! isExactHttpOrigin( parentOrigin ) ) {
		return Promise.reject(
			createError(
				'sandbox_configuration_error',
				'An exact sandbox parent origin is required for AI requests.'
			)
		);
	}

	const shellWindow = windowObject.top;
	if ( ! shellWindow || shellWindow === windowObject ) {
		return Promise.reject(
			createError(
				'sandbox_host_unavailable',
				'The sandbox AI bridge requires a top-level host window.'
			)
		);
	}

	const configuredTimeout = Number( config?.timeoutMs );
	const timeoutMs = Number.isFinite( configuredTimeout )
		? Math.max( 1000, Math.min( 120000, configuredTimeout ) )
		: DEFAULT_TIMEOUT_MS;
	const requestId = createRequestId( windowObject );

	const message = {
		channel: SANDBOX_CHANNEL,
		version: SANDBOX_VERSION,
		type: SANDBOX_REQUEST_TYPE,
		requestId,
		operation,
		input,
	};

	return new Promise( ( resolve, reject ) => {
		const cleanup = () => {
			windowObject.removeEventListener( 'message', handleMessage );
			if ( timer ) {
				windowObject.clearTimeout( timer );
			}
		};

		const fail = ( error ) => {
			cleanup();
			reject( error );
		};

		const handleMessage = ( event ) => {
			if (
				event.source !== shellWindow ||
				event.origin !== parentOrigin
			) {
				return;
			}

			const response = event.data;
			if (
				! isPlainObject( response ) ||
				response.requestId !== requestId
			) {
				return;
			}

			if (
				response.channel !== SANDBOX_CHANNEL ||
				response.version !== SANDBOX_VERSION ||
				response.type !== SANDBOX_RESPONSE_TYPE ||
				typeof response.ok !== 'boolean'
			) {
				fail(
					createError(
						'sandbox_invalid_response',
						'The sandbox returned an invalid AI response.'
					)
				);
				return;
			}

			if ( ! response.ok ) {
				if (
					! isPlainObject( response.error ) ||
					typeof response.error.code !== 'string' ||
					typeof response.error.message !== 'string'
				) {
					fail(
						createError(
							'sandbox_invalid_response',
							'The sandbox returned an invalid AI error.'
						)
					);
					return;
				}

				fail(
					createError(
						response.error.code,
						sandboxErrorMessage(
							response.error.code,
							response.error.message
						)
					)
				);
				return;
			}

			if ( ! validateOutput( operation, response.output ) ) {
				fail(
					createError(
						'sandbox_invalid_response',
						'The sandbox AI output did not match the requested operation.'
					)
				);
				return;
			}

			if (
				response.usage !== undefined &&
				! isPlainObject( response.usage )
			) {
				fail(
					createError(
						'sandbox_invalid_response',
						'The sandbox returned invalid AI usage data.'
					)
				);
				return;
			}

			cleanup();
			resolve( {
				output: response.output,
				...( response.usage === undefined
					? {}
					: { usage: response.usage } ),
			} );
		};

		windowObject.addEventListener( 'message', handleMessage );
		const timer = windowObject.setTimeout( () => {
			fail(
				createError(
					'sandbox_timeout',
					'The sandbox AI request timed out.'
				)
			);
		}, timeoutMs );

		try {
			shellWindow.postMessage( message, parentOrigin );
		} catch {
			fail(
				createError(
					'sandbox_post_message_failed',
					'The sandbox AI request could not be sent.'
				)
			);
		}
	} );
}

/**
 * Run a named Ollie AI operation.
 *
 * Production requests retain the existing WordPress Abilities REST transport.
 * Sandbox requests cross the nested iframe boundary using a strict, token-free
 * postMessage protocol; the top-level shell owns sandbox identity and auth.
 *
 * @param {Object} options             Request options.
 * @param {string} options.operation   Named AI operation.
 * @param {Object} options.input       Operation input.
 * @param {Object} options.sandbox     Localized sandbox configuration.
 * @param {string} options.requestPath Optional production REST path override.
 * @return {Promise<Object>} Ability-shaped response.
 */
export function requestAI( {
	operation,
	input,
	sandbox,
	requestPath,
	windowObject = window,
} ) {
	if ( ! Object.values( AI_OPERATIONS ).includes( operation ) ) {
		return Promise.reject(
			createError( 'invalid_operation', 'Unknown Ollie AI operation.' )
		);
	}

	if ( ! isPlainObject( input ) ) {
		return Promise.reject(
			createError( 'invalid_input', 'Ollie AI input must be an object.' )
		);
	}

	if ( sandbox?.enabled === true ) {
		return enqueueSandboxRequest( () =>
			requestFromSandbox( operation, input, sandbox, windowObject )
		);
	}

	return apiFetch( {
		path: requestPath || ABILITY_PATHS[ operation ],
		method: 'POST',
		data: { input },
	} );
}
