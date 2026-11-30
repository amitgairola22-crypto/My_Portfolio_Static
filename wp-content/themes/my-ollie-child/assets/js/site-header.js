( function () {
	/* ---- Glassmorphism on scroll ---- */
	var header = document.querySelector( '.sfp-header' );
	if ( header ) {
		var onScroll = function () {
			if ( window.scrollY > 10 ) {
				header.classList.add( 'sfp-header--scrolled' );
			} else {
				header.classList.remove( 'sfp-header--scrolled' );
			}
		};
		window.addEventListener( 'scroll', onScroll, { passive: true } );
		onScroll();
	}

	/* ---- Search panel ---- */
	var toggle = document.querySelector( '.sfp-search__toggle' );
	var panel  = document.querySelector( '.sfp-search__panel' );

	if ( ! toggle || ! panel ) {
		return;
	}

	var input = panel.querySelector( '.sfp-search__input' );

	function open() {
		panel.removeAttribute( 'hidden' );
		toggle.setAttribute( 'aria-expanded', 'true' );
		if ( input ) {
			input.focus();
		}
	}

	function close() {
		panel.setAttribute( 'hidden', '' );
		toggle.setAttribute( 'aria-expanded', 'false' );
	}

	function isOpen() {
		return ! panel.hasAttribute( 'hidden' );
	}

	toggle.addEventListener( 'click', function ( e ) {
		e.stopPropagation();
		if ( isOpen() ) {
			close();
		} else {
			open();
		}
	} );

	document.addEventListener( 'click', function ( e ) {
		if ( isOpen() && ! panel.contains( e.target ) && e.target !== toggle ) {
			close();
		}
	} );

	document.addEventListener( 'keydown', function ( e ) {
		if ( e.key === 'Escape' && isOpen() ) {
			close();
			toggle.focus();
		}
	} );
} )();
