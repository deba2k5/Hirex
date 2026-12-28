import type { Config } from "tailwindcss";

export default {
	darkMode: ["class"],
	content: [
		"./pages/**/*.{ts,tsx}",
		"./components/**/*.{ts,tsx}",
		"./app/**/*.{ts,tsx}",
		"./src/**/*.{ts,tsx}",
	],
	prefix: "",
	theme: {
		container: {
			center: true,
			padding: '2rem',
			screens: {
				'2xl': '1400px'
			}
		},
		extend: {
			fontFamily: {
				// Hirex "Meadow": Geist for text, Newsreader (light) for headlines, Geist Mono for data.
				sans: ['Geist', 'ui-sans-serif', 'system-ui', 'sans-serif'],
				display: ['Newsreader', 'Georgia', 'serif'],
				serif: ['Newsreader', 'Georgia', 'serif'],
				mono: ['"Geist Mono"', 'ui-monospace', 'monospace'],
			},
			colors: {
				// Hirex "Meadow": white paper, ink type, one blue. `ink` is the text colour; its numbered
				// steps, `volt`, `champagne` and `ivory` belong to the previous dark page in landing/signal.
				ink: {
					DEFAULT: '#0b0b0f',
					950: '#070708',
					900: '#0c0c0e',
					800: '#131316',
					700: '#1b1b1f',
					600: '#26262b',
				},
				champagne: {
					DEFAULT: '#c8ff2e',
					light: '#e2ff8f',
					deep: '#8fbf0f',
				},
				volt: {
					DEFAULT: '#c8ff2e',
					light: '#e2ff8f',
					deep: '#8fbf0f',
				},
				ivory: '#edeae3',
				/** light surfaces, from just off white to a hairline grey */
				paper: {
					50: '#fafafb',
					100: '#f4f4f6',
					200: '#ececf0',
					300: '#e2e2e8',
				},
				/** the one accent: links, focus, selection, progress, "this is live" */
				brand: {
					DEFAULT: '#1b48e8',
					deep: '#12319e',
					night: '#0c2274',
					soft: '#eef1fd',
				},
				/** status colours, dark enough to read as text on white */
				signal: {
					red: '#c62828',
					// text-signal-amber reads on white; bg-signal-amber-fill is the brighter orange for bars and dots
					amber: { DEFAULT: '#b45309', fill: '#e8853a' },
					blue: '#0a7ea4',
					green: '#0f7a45',
				},
				border: 'hsl(var(--border))',
				input: 'hsl(var(--input))',
				ring: 'hsl(var(--ring))',
				background: 'hsl(var(--background))',
				foreground: 'hsl(var(--foreground))',
				primary: {
					DEFAULT: 'hsl(var(--primary))',
					foreground: 'hsl(var(--primary-foreground))'
				},
				secondary: {
					DEFAULT: 'hsl(var(--secondary))',
					foreground: 'hsl(var(--secondary-foreground))'
				},
				destructive: {
					DEFAULT: 'hsl(var(--destructive))',
					foreground: 'hsl(var(--destructive-foreground))'
				},
				muted: {
					DEFAULT: 'hsl(var(--muted))',
					foreground: 'hsl(var(--muted-foreground))'
				},
				accent: {
					DEFAULT: 'hsl(var(--accent))',
					foreground: 'hsl(var(--accent-foreground))'
				},
				popover: {
					DEFAULT: 'hsl(var(--popover))',
					foreground: 'hsl(var(--popover-foreground))'
				},
				card: {
					DEFAULT: 'hsl(var(--card))',
					foreground: 'hsl(var(--card-foreground))'
				},
				sidebar: {
					DEFAULT: 'hsl(var(--sidebar-background))',
					foreground: 'hsl(var(--sidebar-foreground))',
					primary: 'hsl(var(--sidebar-primary))',
					'primary-foreground': 'hsl(var(--sidebar-primary-foreground))',
					accent: 'hsl(var(--sidebar-accent))',
					'accent-foreground': 'hsl(var(--sidebar-accent-foreground))',
					border: 'hsl(var(--sidebar-border))',
					ring: 'hsl(var(--sidebar-ring))'
				}
			},
			borderRadius: {
				lg: 'var(--radius)',
				md: 'calc(var(--radius) - 2px)',
				sm: 'calc(var(--radius) - 4px)',
				// Meadow is crisp: large radii are pulled in so cards read as paper, not bubbles
				xl: '10px',
				'2xl': '12px',
				'3xl': '16px'
			},
			keyframes: {
				'accordion-down': {
					from: {
						height: '0'
					},
					to: {
						height: 'var(--radix-accordion-content-height)'
					}
				},
				'accordion-up': {
					from: {
						height: 'var(--radix-accordion-content-height)'
					},
					to: {
						height: '0'
					}
				},
				'marquee': {
					from: { transform: 'translateX(0)' },
					to: { transform: 'translateX(-50%)' }
				},
				'float-slow': {
					'0%, 100%': { transform: 'translateY(0)' },
					'50%': { transform: 'translateY(-10px)' }
				},
				'shimmer': {
					from: { backgroundPosition: '200% 0' },
					to: { backgroundPosition: '-200% 0' }
				},
				'pulse-ring': {
					'0%': { boxShadow: '0 0 0 0 rgba(27,72,232,.4)' },
					'70%': { boxShadow: '0 0 0 10px rgba(27,72,232,0)' },
					'100%': { boxShadow: '0 0 0 0 rgba(27,72,232,0)' }
				}
			},
			animation: {
				'accordion-down': 'accordion-down 0.2s ease-out',
				'accordion-up': 'accordion-up 0.2s ease-out',
				'marquee': 'marquee 40s linear infinite',
				'marquee-fast': 'marquee 22s linear infinite',
				'float-slow': 'float-slow 7s ease-in-out infinite',
				'shimmer': 'shimmer 6s linear infinite',
				'pulse-ring': 'pulse-ring 2.4s ease-out infinite'
			}
		}
	},
	plugins: [require("tailwindcss-animate")],
} satisfies Config;
