/**
 * Portfolio GSAP Animations
 * Uses GSAP + ScrollTrigger for smooth motion.
 * Respects prefers-reduced-motion throughout.
 */
( function () {
	'use strict';

	if ( typeof gsap === 'undefined' ) return;

	// Signals CSS to step back — GSAP takes over hero animations
	document.body.classList.add( 'js-gsap' );

	var prefersReducedMotion = window.matchMedia( '(prefers-reduced-motion: reduce)' ).matches;

	// ── Scroll progress bar ──────────────────────────────────────────
	var progressBar = document.createElement( 'div' );
	progressBar.className = 'sfp-scroll-progress';
	document.body.prepend( progressBar );
	window.addEventListener( 'scroll', function () {
		var scrollTop  = window.scrollY;
		var docHeight  = document.documentElement.scrollHeight - window.innerHeight;
		var progress   = docHeight > 0 ? ( scrollTop / docHeight ) * 100 : 0;
		progressBar.style.width = progress + '%';
	}, { passive: true } );

	// ── Reduced motion: skip all animations, reveal everything ──────
	if ( prefersReducedMotion ) {
		document.querySelectorAll( '[data-reveal]' ).forEach( function ( el ) {
			el.classList.add( 'is-visible' );
		} );
		return;
	}

	// ── Register ScrollTrigger ───────────────────────────────────────
	if ( typeof ScrollTrigger !== 'undefined' ) {
		gsap.registerPlugin( ScrollTrigger );
	}

	var EASE_OUT    = 'cubic-bezier(0.23, 1, 0.32, 1)';
	var EASE_SPRING = { type: 'spring', duration: 0.6, bounce: 0.15 };

	// ── 1. Hero letter reveal — the page's single orchestrated entrance
	var heroLetters = document.querySelectorAll( '.sfp-hero__letter' );
	var heroEyebrow = document.querySelector( '.sfp-hero__eyebrow' );
	var heroMeta    = document.querySelector( '.sfp-hero__meta' );
	var heroSub     = document.querySelector( '.sfp-hero__sub' );
	var heroActions = document.querySelector( '.sfp-hero__actions' );
	var heroTags    = document.querySelector( '.sfp-hero__tags' );
	var heroVisual  = document.querySelector( '.sfp-hero__visual' );

	if ( heroLetters.length ) {
		gsap.set( heroLetters, { yPercent: 110, opacity: 0 } );
		if ( heroEyebrow )  gsap.set( heroEyebrow,  { opacity: 0, y: 14 } );
		if ( heroMeta )     gsap.set( heroMeta,     { opacity: 0, y: 18 } );
		if ( heroSub )      gsap.set( heroSub,      { opacity: 0, y: 18 } );
		if ( heroActions )  gsap.set( heroActions,  { opacity: 0, y: 14 } );
		if ( heroTags )     gsap.set( heroTags,     { opacity: 0, y: 14 } );
		if ( heroVisual )   gsap.set( heroVisual,   { opacity: 0, x: 36 } );

		var heroTl = gsap.timeline( { delay: 0.12 } );

		if ( heroEyebrow ) {
			heroTl.to( heroEyebrow, { opacity: 1, y: 0, duration: 0.5, ease: EASE_OUT } );
		}

		heroTl.to( heroLetters, {
			yPercent: 0,
			opacity: 1,
			stagger: { each: 0.025, ease: 'power2.inOut' },
			duration: 0.75,
			ease: EASE_OUT
		}, heroEyebrow ? '-=0.15' : 0 );

		var metaItems = [ heroMeta, heroSub ].filter( Boolean );
		if ( metaItems.length ) {
			heroTl.to( metaItems, {
				opacity: 1, y: 0, stagger: 0.08, duration: 0.55, ease: EASE_OUT
			}, '-=0.3' );
		}

		var actionItems = [ heroActions, heroTags ].filter( Boolean );
		if ( actionItems.length ) {
			heroTl.to( actionItems, {
				opacity: 1, y: 0, stagger: 0.08, duration: 0.5, ease: EASE_OUT
			}, '-=0.25' );
		}

		if ( heroVisual ) {
			heroTl.to( heroVisual, { opacity: 1, x: 0, duration: 0.9, ease: EASE_OUT }, '-=0.7' );
		}
	}

	// ── 2. Cinematic hero → spotlight transition ────────────────────
	if ( typeof ScrollTrigger !== 'undefined' ) {
		var heroSec      = document.querySelector( '.sfp-hero' );
		var spotlightSec = document.querySelector( '.sfp-astro-spotlight' );
		var heroHintEl   = document.querySelector( '.sfp-hero__scroll-hint' );

		// Scroll hint fades out early on all screen sizes
		if ( heroSec && heroHintEl ) {
			gsap.to( heroHintEl, {
				opacity: 0, y: -12, ease: 'none',
				scrollTrigger: { trigger: heroSec, start: 'top top', end: '12% top', scrub: 0.4 }
			} );
		}

		// Desktop-only: pin + cinematic transition
		// (the visual column is hidden below 1101px, so there is no code window to animate)
		if ( heroSec && window.matchMedia( '(min-width: 1101px)' ).matches ) {
			var codeWin     = document.querySelector( '.sfp-hero__code-window' );
			var heroRings   = document.querySelectorAll( '.sfp-hero__ring' );
			var exitEyebrow = document.querySelector( '.sfp-hero__eyebrow' );
			var exitHeading = document.querySelector( '.sfp-hero__heading' );
			var exitMeta    = document.querySelector( '.sfp-hero__meta' );
			var exitSub     = document.querySelector( '.sfp-hero__sub' );
			var exitActions = document.querySelector( '.sfp-hero__actions' );
			var exitTags    = document.querySelector( '.sfp-hero__tags' );

			// Establish ring initial state through GSAP — do NOT set transforms in
			// CSS on these elements or GSAP and CSS will fight over the matrix
			if ( heroRings.length ) {
				gsap.set( heroRings, { xPercent: -50, yPercent: -50, scale: 0, opacity: 0 } );
			}

			// One scrubbed timeline that also owns the pin.
			// Using a single ScrollTrigger prevents the double-trigger conflict that
			// appears when pin:true and scrub live on separate ScrollTrigger instances.
			var cinemaTl = gsap.timeline( {
				scrollTrigger: {
					trigger: heroSec,
					start: 'top top',
					end: '+=110%',         // 110vh of pin-scroll distance
					pin: true,
					pinSpacing: true,
					anticipatePin: 1,
					scrub: 1.1,            // 1.1 s lag — smooth but responsive
					invalidateOnRefresh: true,
				}
			} );

			// ─ Phase 1 (t 0 → ~0.46): Left column exits left, staggered per element
			// Each element has a unique x-offset and start time for organic feel
			var exitEls = [
				{ el: exitEyebrow, t: 0,    x: -72  },
				{ el: exitHeading, t: 0.03, x: -100 },
				{ el: exitMeta,    t: 0.06, x: -80  },
				{ el: exitSub,     t: 0.09, x: -92  },
				{ el: exitActions, t: 0.12, x: -76  },
				{ el: exitTags,    t: 0.15, x: -68  },
			];
			exitEls.forEach( function ( item ) {
				if ( ! item.el ) return;
				cinemaTl.to( item.el, {
					x: item.x,
					opacity: 0,
					duration: 0.32,
					ease: 'power2.in',
				}, item.t );
			} );

			// ─ Phase 2 (t 0.09 → ~0.72): Energy rings pulse outward from code window
			// Ring 1 leads, rings 2 and 3 follow with increasing offset and scale
			if ( heroRings.length ) {
				heroRings.forEach( function ( ring, i ) {
					var t0 = 0.09 + i * 0.08;
					// Rise to visible
					cinemaTl.to( ring, {
						scale: 0.95,
						opacity: 0.55 - i * 0.14,
						duration: 0.2,
						ease: 'power1.out',
					}, t0 );
					// Expand and dissolve
					cinemaTl.to( ring, {
						scale: 2.9 + i * 0.65,
						opacity: 0,
						duration: 0.54,
						ease: 'power2.in',
					}, t0 + 0.2 );
				} );
			}

			// ─ Phase 3 (t 0.24 → ~0.98): Code window focuses, then implodes
			if ( codeWin ) {
				// Zoom in — feels like a camera push
				cinemaTl.to( codeWin, {
					scale: 1.07,
					duration: 0.26,
					ease: 'power2.out',
					boxShadow: '0 0 60px rgba(37,99,235,0.2), 0 28px 60px rgba(0,0,0,0.3), 0 0 0 1px rgba(37,99,235,0.24)',
				}, 0.26 );
				// Collapse — the signal has been sent
				cinemaTl.to( codeWin, {
					scale: 0.38,
					opacity: 0,
					y: -55,
					duration: 0.46,
					ease: 'power3.in',
				}, 0.56 );
			}

			// ─ Phase 4 (t 0.52 → ~0.96): Hero background wipes to white
			// Matching the spotlight's background — creates visual continuity
			cinemaTl.to( heroSec, {
				backgroundColor: '#FFFFFF',
				duration: 0.44,
				ease: 'none',
			}, 0.52 );
		}

		// ── Spotlight entrance — all screen sizes ─────────────────────
		if ( spotlightSec ) {
			var spotTextEls = [
				spotlightSec.querySelector( '.sfp-astro-spotlight__eyebrow' ),
				spotlightSec.querySelector( '.sfp-astro-spotlight__headline' ),
				spotlightSec.querySelector( '.sfp-astro-spotlight__desc' ),
				spotlightSec.querySelector( '.sfp-astro-spotlight__actions' ),
			].filter( Boolean );

			var spotFlowEls    = spotlightSec.querySelectorAll( '.sfp-astro-flow__node, .sfp-astro-flow__arrow' );
			var spotBenefitEls = spotlightSec.querySelectorAll( '.sfp-astro-spotlight__benefits li' );

			// Left column — slides in from left
			if ( spotTextEls.length ) {
				gsap.from( spotTextEls, {
					opacity: 0,
					x: -40,
					stagger: 0.1,
					duration: 0.68,
					ease: EASE_OUT,
					scrollTrigger: { trigger: spotlightSec, start: 'top 80%', once: true },
				} );
			}

			// Flow diagram nodes — assemble from below, staggered left → right
			if ( spotFlowEls.length ) {
				gsap.from( spotFlowEls, {
					opacity: 0,
					scale: 0.8,
					y: 24,
					stagger: 0.15,
					duration: 0.62,
					ease: EASE_OUT,
					scrollTrigger: { trigger: spotlightSec, start: 'top 75%', once: true },
				} );
			}

			// Benefits list — slides in from right, staggered
			if ( spotBenefitEls.length ) {
				gsap.from( spotBenefitEls, {
					opacity: 0,
					x: 28,
					stagger: 0.09,
					duration: 0.52,
					ease: EASE_OUT,
					scrollTrigger: { trigger: spotlightSec, start: 'top 70%', once: true },
				} );
			}
		}
	}

	// ── 3. Work list row stagger ─────────────────────────────────────
	var workRows = document.querySelectorAll( '.sfp-work-row' );
	if ( workRows.length && typeof ScrollTrigger !== 'undefined' ) {
		gsap.from( workRows, {
			opacity: 0,
			x: -20,
			stagger: 0.065,
			duration: 0.55,
			ease: EASE_OUT,
			scrollTrigger: { trigger: '.sfp-work-list', start: 'top 80%' }
		} );
	}

	// ── 4. Stats counter animation ───────────────────────────────────
	if ( typeof ScrollTrigger !== 'undefined' ) {
		document.querySelectorAll( '.sfp-about-stat__value, .sfp-counter' ).forEach( function ( el ) {
			var text    = el.textContent.trim();
			var numPart = parseFloat( text.replace( /[^0-9.]/g, '' ) );
			var suffix  = text.replace( /[0-9.]/g, '' ).trim();
			if ( isNaN( numPart ) || numPart === 0 ) return;

			var counter = { val: 0 };
			gsap.to( counter, {
				val: numPart,
				duration: 1.6,
				ease: 'power2.out',
				onUpdate: function () {
					var formatted = numPart % 1 === 0 ? Math.round( counter.val ) : counter.val.toFixed( 1 );
					el.textContent = formatted + suffix;
				},
				scrollTrigger: { trigger: el, start: 'top 85%', once: true }
			} );
		} );
	}

	// ── 5. Generic [data-reveal] scroll reveals ──────────────────────
	// Use ScrollTrigger.create + gsap.to() — NOT gsap.from().
	// gsap.from() immediately sets opacity:0 as an inline style on every
	// [data-reveal] element before the trigger fires, which overrides the
	// CSS .is-visible rule and leaves elements permanently invisible.
	// gsap.to() reads the current CSS state (opacity:0 from [data-reveal])
	// and only applies inline styles once the element enters the viewport.
	if ( typeof ScrollTrigger !== 'undefined' ) {
		document.querySelectorAll( '[data-reveal]' ).forEach( function ( el ) {
			var delay = parseInt( el.getAttribute( 'data-reveal-delay' ) || '0', 10 ) * 0.08;
			ScrollTrigger.create( {
				trigger: el,
				start: 'top 88%',
				once: true,
				onEnter: function () {
					gsap.to( el, {
						opacity: 1,
						y: 0,
						duration: 0.6,
						delay: delay,
						ease: EASE_OUT,
						clearProps: 'transform,opacity',
						onComplete: function () { el.classList.add( 'is-visible' ); }
					} );
				}
			} );
		} );
	}

	// ── 6. Work row number accent on hover ───────────────────────────
	document.querySelectorAll( '.sfp-work-row' ).forEach( function ( row ) {
		var num = row.querySelector( '.sfp-work-row__num' );
		if ( ! num ) return;
		row.addEventListener( 'mouseenter', function () {
			gsap.to( num, { color: '#2563EB', duration: 0.2, ease: 'none' } );
		} );
		row.addEventListener( 'mouseleave', function () {
			gsap.to( num, { color: '#CBD5E1', duration: 0.3, ease: 'none' } );
		} );
	} );

}() );
