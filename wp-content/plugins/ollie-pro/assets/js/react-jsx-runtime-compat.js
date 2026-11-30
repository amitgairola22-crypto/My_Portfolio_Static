/**
 * @license React
 * react-jsx-runtime.production.min.js
 *
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found at
 * https://github.com/facebook/react/blob/v18.2.0/LICENSE
 *
 * Adapted to the WordPress browser global used by @wordpress/scripts.
 */
( function ( window, React ) {
	'use strict';

	if ( window.ReactJSXRuntime ) {
		return;
	}

	var elementType = Symbol.for( 'react.element' );
	var fragmentType = Symbol.for( 'react.fragment' );
	var hasOwnProperty = Object.prototype.hasOwnProperty;
	var currentOwner =
		React.__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED.ReactCurrentOwner;
	var reservedProps = {
		key: true,
		ref: true,
		__self: true,
		__source: true,
	};

	function jsx( type, config, maybeKey ) {
		var propName;
		var props = {};
		var key = null;
		var ref = null;

		if ( maybeKey !== undefined ) {
			key = '' + maybeKey;
		}

		if ( config.key !== undefined ) {
			key = '' + config.key;
		}

		if ( config.ref !== undefined ) {
			ref = config.ref;
		}

		for ( propName in config ) {
			if (
				hasOwnProperty.call( config, propName ) &&
				! reservedProps.hasOwnProperty( propName )
			) {
				props[ propName ] = config[ propName ];
			}
		}

		if ( type && type.defaultProps ) {
			for ( propName in type.defaultProps ) {
				if ( props[ propName ] === undefined ) {
					props[ propName ] = type.defaultProps[ propName ];
				}
			}
		}

		return {
			$$typeof: elementType,
			type: type,
			key: key,
			ref: ref,
			props: props,
			_owner: currentOwner.current,
		};
	}

	window.ReactJSXRuntime = {
		Fragment: fragmentType,
		jsx: jsx,
		jsxs: jsx,
	};
} )( window, React );
