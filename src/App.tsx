import type { ReactElement } from 'react';
import { useState } from 'react';

export function App(): ReactElement {
  const [count, setCount] = useState(0);

  return (
    <main>
      <h1>React starter</h1>
      <p>Replace this example with your first component.</p>
      <div className="counter">
        <button
          type="button"
          onClick={() => {
            setCount((current) => current + 1);
          }}
        >
          Add one
        </button>
        <output aria-label="Click count">{count}</output>
      </div>
    </main>
  );
}
