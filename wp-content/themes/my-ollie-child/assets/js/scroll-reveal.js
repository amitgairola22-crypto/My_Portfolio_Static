( function () {
	// Defer until load so GSAP (loaded from CDN) has had a chance to register.
	// If GSAP is present it owns [data-reveal] animations; skip the CSS fallback.
	function init() {
		if ( typeof gsap !== 'undefined' ) {
			return;
		}

		if ( ! window.IntersectionObserver ) {
			return;
		}

		var elements = document.querySelectorAll( '[data-reveal]' );
		if ( ! elements.length ) {
			return;
		}

		var observer = new IntersectionObserver(
			function ( entries ) {
				entries.forEach( function ( entry ) {
					if ( entry.isIntersecting ) {
						entry.target.classList.add( 'is-visible' );
						observer.unobserve( entry.target );
					}
				} );
			},
			{ threshold: 0.07, rootMargin: '0px 0px -48px 0px' }
		);

		elements.forEach( function ( el ) {
			observer.observe( el );
		} );
	}

	if ( document.readyState === 'complete' ) {
		init();
	} else {
		window.addEventListener( 'load', init );
	}
}() );
