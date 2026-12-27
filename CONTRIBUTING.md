# Contributing to Hirex

Thank you for your interest in contributing to Hirex!

We welcome contributions that improve the project's functionality, documentation, security, and user experience.

## Getting Started

Before contributing, make sure you have:

- Node.js 24
- npm
- Git
- A MongoDB instance (local or hosted)

## Local Setup

1. Fork the Hirex repository.

2. Clone your fork:
   
   git clone https://github.com/YOUR-USERNAME/Hirex.git

3. Navigate to the project directory:
   
   cd Hirex

4. Install dependencies:
   
   npm ci

5. Copy ".env.example" to ".env" and configure the required environment variables.

6. Start the application:
   
   npm run dev:all

## Making Changes

- Create a separate branch for your changes.
- Keep changes focused and easy to review.
- Follow the existing project structure and coding style.
- Write clear and meaningful commit messages.
- Do not commit passwords, API keys, database credentials, or private candidate information.

## Checks Before Submitting

Run the relevant checks for your changes:

npm run lint
npx tsc --noEmit -p tsconfig.app.json
npm run build

For API-related changes, run the relevant smoke checks where possible.

## Pull Request Guidelines

When submitting a pull request:

- Provide a clear title and description.
- Explain what you changed and why.
- Link the related issue.
- Include steps to reproduce or review the changes.
- Mention the checks you performed.
- Include screenshots for user-interface changes when relevant.

## Reporting Bugs

Please use the GitHub bug report template to report bugs.

Include reproduction steps, expected behaviour, actual behaviour, and relevant environment details.

Do not include real candidate data or sensitive personal information.

## Suggesting Features

Use the feature request template to suggest improvements.

Explain the problem, the proposed solution, and its expected benefits.

## Security and Privacy

Never report security vulnerabilities through public GitHub issues.

Use the private reporting method documented in "SECURITY.md".

Never publish real candidate information, biometric data, passwords, or confidential information.

Thank you for helping improve Hirex!
